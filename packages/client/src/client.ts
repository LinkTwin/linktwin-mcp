import editionApis, { type EditionApis } from "./edition.js";
import { LinkTwinApiError, LinkTwinConfigError } from "./errors.js";
import { eventName, linkRef, wholeId } from "./ids.js";
import type { QueryValue, RequestOptions } from "./internal.js";
import type {
  AccountInfoResponse,
  AccountSettingsInput,
  BulkApplyResponse,
  BulkEditChange,
  BulkEditOptions,
  BulkEditResult,
  BulkLastResponse,
  BulkPreviewResponse,
  BulkUndoResponse,
  BulkUndoResult,
  CreateLinkTagInput,
  CreateWebhookInput,
  CreateWebhookResponse,
  LinkTagListResponse,
  LinkTagResponse,
  UpdateLinkTagInput,
  WebhookEventsResponse,
  WebhookListResponse,
  WebhookRecentResponse,
  WebhookResponse,
  WebhookTestResponse,
  BulkAssignInput,
  BulkDeleteResponse,
  Collection,
  CollectionListResponse,
  CreateCollectionInput,
  CreateDomainInput,
  CreateLinkInput,
  CreatePixelInput,
  CreateQrInput,
  DashboardStatsParams,
  DetailedStatsParams,
  DomainListResponse,
  LinkDetailResponse,
  LinkListResponse,
  LinkMutationResponse,
  LinkTwinClientOptions,
  ListLinksParams,
  Pixel,
  PixelListResponse,
  QrListResponse,
  SimpleMessageResponse,
  StatsResponse,
  UpdateCollectionInput,
  UpdateDomainInput,
  UpdateLinkInput,
  UpdatePixelInput,
  UpdateQrInput,
} from "./types.js";

const DEFAULT_BASE_URL = "https://linktw.in";
const DEFAULT_TIMEOUT = 30_000;
/** Cap auto-wait on a 429 so a single tool/CLI call never hangs for long. */
const MAX_RETRY_WAIT_MS = 5_000;

/**
 * The timeout of the bulk edit's apply and undo calls: one chunk of new destinations can
 * take about 80 s on the server (each link's page is read for its title and image).
 */
const BULK_TIMEOUT = 120_000;

/** The most undo calls `links.bulkUndoAll()` makes (25 links a call, a change has at most 500). */
const MAX_UNDO_CALLS = 100;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const isNumericId = (value: string | number): boolean => /^\d+$/.test(String(value).trim());

/**
 * The API groups edition.ts (an extension point) adds; declaring them here keeps one class
 * whatever it adds.
 */
export interface LinkTwinClient extends EditionApis {}

/**
 * Thin, typed client for the LinkTwin REST API.
 *
 * Every method returns the parsed JSON response. Any unsuccessful call
 * (transport error, non-JSON body, auth failure, rate limit, or an `error`
 * flag other than 0) throws a {@link LinkTwinApiError}.
 */
export class LinkTwinClient {
  readonly apiRoot: string;
  /** The API root's origin and path (no trailing slash), for request()'s check. */
  private readonly apiOrigin: string;
  private readonly apiPath: string;
  private readonly apiKey: string;
  private readonly timeout: number;
  private readonly fetchImpl: typeof fetch;
  private readonly extraHeaders: NonNullable<LinkTwinClientOptions["headers"]>;

  constructor(options: LinkTwinClientOptions = {}) {
    const apiKey = options.apiKey ?? process.env.LINKTWIN_API_KEY ?? "";
    if (!apiKey) {
      throw new LinkTwinConfigError(
        "Missing LinkTwin API key. Pass { apiKey } or set the LINKTWIN_API_KEY environment variable. " +
          "You can find your key on the LinkTwin Settings page (/user/settings).",
      );
    }
    // A blank value counts as unset: "" would otherwise become https:///api, host "api".
    const baseUrl =
      [options.baseUrl, process.env.LINKTWIN_BASE_URL].find((value) => typeof value === "string" && value.trim() !== "") ??
      DEFAULT_BASE_URL;
    this.apiKey = apiKey;
    this.apiRoot = LinkTwinClient.normalizeApiRoot(baseUrl);
    let root: URL;
    try {
      root = new URL(this.apiRoot);
    } catch {
      throw new LinkTwinConfigError(`The LinkTwin base URL "${baseUrl}" is not a valid URL (e.g. https://linktw.in).`);
    }
    if (root.search || root.hash || this.apiRoot.includes("?") || this.apiRoot.includes("#")) {
      throw new LinkTwinConfigError(`The LinkTwin base URL "${baseUrl}" must be a site root such as https://linktw.in, without ? or #.`);
    }
    // A host without a dot ("https://" reads as host "api", "https:/linktw.in" as host
    // "https") would get the API key: only a domain, an IP address or localhost.
    if (!root.hostname.includes(".") && root.hostname !== "localhost" && !root.hostname.startsWith("[")) {
      throw new LinkTwinConfigError(`The LinkTwin base URL "${baseUrl}" has no domain (e.g. https://linktw.in).`);
    }
    this.apiOrigin = root.origin;
    this.apiPath = root.pathname.replace(/\/+$/, "");
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.extraHeaders = options.headers ?? {};

    if (typeof this.fetchImpl !== "function") {
      throw new LinkTwinConfigError(
        "No fetch implementation available. Use Node.js 18+ or pass a custom { fetch }.",
      );
    }

    Object.assign(this, editionApis((method, path, requestOptions) => this.request(method, path, requestOptions)));
  }

  /** Turn a site root (or an `.../api` URL) into a clean `<root>/api` base. */
  static normalizeApiRoot(baseUrl: string): string {
    let root = baseUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(root)) root = `https://${root}`;
    if (!/\/api$/i.test(root)) root = `${root}/api`;
    return root;
  }

  /* ------------------------------------------------------------------ */
  /* Core request                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * The address of an API path. Every caller-supplied part of `path` has been checked and
   * encoded already (ids.ts); this is the second line: the path must resolve to exactly
   * itself under the API root. A `..` or `.` segment, a `?`, a `#`, a `\` or any character
   * the URL parser would change makes the address differ, and nothing is sent.
   */
  private buildUrl(path: string, query?: Record<string, QueryValue>): string {
    let url: URL | undefined;
    try {
      url = path.startsWith("/") && !path.startsWith("//") ? new URL(this.apiRoot + path) : undefined;
    } catch {
      url = undefined;
    }
    if (!url || url.origin !== this.apiOrigin || url.pathname !== this.apiPath + path || url.search !== "" || url.hash !== "") {
      throw new LinkTwinApiError(`Refused to call "${path}": it is not a plain path under ${this.apiRoot}/.`, {
        code: "invalid_path",
      });
    }
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        url.searchParams.set(key, Array.isArray(value) ? JSON.stringify(value) : String(value));
      }
    }
    return url.toString();
  }

  private async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      ...(typeof this.extraHeaders === "function" ? this.extraHeaders() : this.extraHeaders),
    };
    const init: RequestInit = { method, headers };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    const timeout = options.timeout ?? this.timeout;
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      let response: Response;
      try {
        response = await this.fetchImpl(url, { ...init, signal: controller.signal });
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof Error && err.name === "AbortError") {
          throw new LinkTwinApiError(`Request timed out after ${timeout}ms: ${method} ${path}`);
        }
        throw new LinkTwinApiError(
          `Network error calling ${method} ${path}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        clearTimeout(timer);
      }

      const raw = await response.text();
      let parsed: unknown;
      try {
        parsed = raw ? JSON.parse(raw) : {};
      } catch {
        throw new LinkTwinApiError(
          `Expected JSON from ${method} ${path} but got ${response.status} ${response.statusText}.`,
          { status: response.status, body: raw.slice(0, 500) },
        );
      }

      const body = parsed as Record<string, unknown>;
      const errorFlag = body?.error;
      const rateLimited =
        response.status === 429 || errorFlag === 429 || errorFlag === "429";

      if (rateLimited) {
        const retryAfter = this.parseRetryAfter(response, body);
        if (attempt < 1) {
          await sleep(Math.min((retryAfter ?? 1) * 1000, MAX_RETRY_WAIT_MS));
          continue;
        }
        throw new LinkTwinApiError("LinkTwin API rate limit exceeded. Try again shortly.", {
          status: 429,
          apiError: errorFlag,
          body,
          retryAfter,
        });
      }

      const ok = errorFlag === 0 || errorFlag === "0" || errorFlag === undefined || errorFlag === null;
      if (!response.ok && errorFlag === undefined) {
        throw new LinkTwinApiError(
          `${method} ${path} failed with HTTP ${response.status} ${response.statusText}.`,
          { status: response.status, body },
        );
      }
      if (!ok) {
        const message =
          (typeof body.message === "string" && body.message) ||
          `${method} ${path} returned an API error (error=${String(errorFlag)}).`;
        throw new LinkTwinApiError(message, {
          status: response.status,
          apiError: errorFlag,
          code: typeof body.error_code === "string" ? body.error_code : undefined,
          body,
        });
      }

      return parsed as T;
    }
  }

  private parseRetryAfter(response: Response, body: Record<string, unknown>): number | undefined {
    const header = response.headers.get("Retry-After") ?? response.headers.get("retry-after");
    if (header && /^\d+$/.test(header)) return Number(header);
    const fromBody = body["Retry-After"];
    if (typeof fromBody === "number") return fromBody;
    if (typeof fromBody === "string" && /^\d+$/.test(fromBody)) return Number(fromBody);
    return undefined;
  }

  /* ------------------------------------------------------------------ */
  /* Links                                                               */
  /* ------------------------------------------------------------------ */

  links = {
    list: (params: ListLinksParams = {}): Promise<LinkListResponse> =>
      this.request<LinkListResponse>("GET", "/urls", {
        query: {
          ...params,
          collections: params.collections,
          // The API takes tags as one text with commas: ?tags=name,3
          tags: Array.isArray(params.tags) ? params.tags.join(",") : params.tags,
        },
      }),

    get: async (idOrShortUrl: string | number, timezone?: string): Promise<LinkDetailResponse> =>
      this.request<LinkDetailResponse>("GET", `/url/${linkRef(idOrShortUrl)}`, {
        query: { timezone },
      }),

    create: (data: CreateLinkInput): Promise<LinkMutationResponse> =>
      this.request<LinkMutationResponse>("POST", "/url/add", { body: data }),

    update: async (idOrShortUrl: string | number, data: UpdateLinkInput): Promise<LinkMutationResponse> => {
      const ref = linkRef(idOrShortUrl);
      return isNumericId(ref)
        ? this.request<LinkMutationResponse>("PUT", `/url/${ref}/update`, { body: data })
        : this.request<LinkMutationResponse>("PUT", `/url/update/${ref}`, { body: data });
    },

    delete: async (idOrShortUrl: string | number): Promise<SimpleMessageResponse> => {
      const ref = linkRef(idOrShortUrl);
      return isNumericId(ref)
        ? this.request<SimpleMessageResponse>("DELETE", `/url/${ref}/delete`)
        : this.request<SimpleMessageResponse>("DELETE", `/url/delete/${ref}`);
    },

    bulkDelete: (ids: number[]): Promise<BulkDeleteResponse> =>
      this.request<BulkDeleteResponse>("POST", "/urls/delete", { body: { ids } }),

    /**
     * What a bulk edit would do to these links (at most 500), without saving anything:
     * counts, a few before/after samples, the links that cannot change, and `ids`, the
     * links that would change.
     */
    bulkPreview: (ids: number[], change: BulkEditChange): Promise<BulkPreviewResponse> =>
      this.request<BulkPreviewResponse>("POST", "/urls/bulk/preview", { body: { ...change, ids } }),

    /**
     * One chunk of a bulk edit (at most the preview's `chunk` ids). Send the first answer's
     * `edit_id` with the next chunks so the whole change is one undo. `bulkEdit` does it all.
     */
    bulkApply: (ids: number[], change: BulkEditChange, editId?: number): Promise<BulkApplyResponse> =>
      this.request<BulkApplyResponse>("POST", "/urls/bulk/apply", {
        body: { ...change, ids, ...(editId ? { edit_id: editId } : {}) },
        timeout: Math.max(this.timeout, BULK_TIMEOUT),
      }),

    /**
     * The whole bulk edit: the preview, then the links that change in chunks of the
     * preview's size, one change (one `edit_id`) that `bulkUndo` can take back for 24 hours.
     * An error on the first chunk throws (nothing changed); a later one stops the change and
     * is returned in `stopped`, with the ids not sent in `skipped`.
     */
    bulkEdit: async (ids: number[], change: BulkEditChange, opts: BulkEditOptions = {}): Promise<BulkEditResult> => {
      const preview = (await this.links.bulkPreview(ids, change)).data;
      const todo = [...(preview.ids ?? [])];
      const result: BulkEditResult = {
        edit_id: null,
        op: String(preview.op ?? change.op),
        label: preview.label ?? "",
        changed: [],
        unchanged: [],
        failed: [],
        flagged: null,
        skipped: [],
        stopped: null,
        preview,
      };
      const size = Number.isInteger(preview.chunk) && preview.chunk > 0 ? preview.chunk : 4;
      const total = todo.length;
      let done = 0;
      while (todo.length > 0) {
        const part = todo.splice(0, size);
        let answer: BulkApplyResponse;
        try {
          answer = await this.links.bulkApply(part, change, result.edit_id ?? undefined);
        } catch (err) {
          if (done === 0) throw err;
          result.stopped = err instanceof Error ? err.message : String(err);
          result.skipped = [...part, ...todo];
          break;
        }
        const d = answer.data;
        if (d.edit_id) result.edit_id = d.edit_id;
        result.changed.push(...(d.changed ?? []));
        result.unchanged.push(...(d.unchanged ?? []));
        result.failed.push(...(d.failed ?? []));
        result.flagged = result.flagged ?? d.flagged ?? null;
        done += part.length;
        opts.onChunk?.({ done, total, answer: d });
      }
      return result;
    },

    /**
     * Take back a part of a bulk edit (25 links a call; `editId` absent = the last change).
     * Call again while `remaining` is above 0, or use `bulkUndoAll`.
     */
    bulkUndo: (editId?: number): Promise<BulkUndoResponse> =>
      this.request<BulkUndoResponse>("POST", "/urls/bulk/undo", {
        body: editId ? { edit_id: editId } : {},
        timeout: Math.max(this.timeout, BULK_TIMEOUT),
      }),

    /** Take back a whole bulk edit (`editId` absent = the last change): undo calls until nothing remains. */
    bulkUndoAll: async (editId?: number): Promise<BulkUndoResult> => {
      const total: BulkUndoResult = { edit_id: editId ?? null, message: "", restored: 0, kept: 0, remaining: 0, done: false, issues: [], calls: 0 };
      for (;;) {
        const answer = await this.links.bulkUndo(total.edit_id ?? undefined);
        const d = answer.data;
        total.calls++;
        // Every later call names the change the first one found (the last change can move on).
        if (d.edit_id) total.edit_id = d.edit_id;
        if (answer.message) total.message = answer.message;
        total.restored += d.restored ?? 0;
        total.kept += d.kept ?? 0;
        total.issues.push(...(d.issues ?? []));
        const before = total.remaining;
        total.remaining = d.remaining ?? 0;
        total.done = Boolean(d.done);
        if (total.done || total.remaining <= 0) break;
        // A call that moved nothing would loop for ever: stop and say what is left.
        const moved = (d.restored ?? 0) + (d.kept ?? 0) > 0 || (total.calls > 1 && total.remaining < before);
        if (!moved || total.calls >= MAX_UNDO_CALLS) break;
      }
      return total;
    },

    /** The bulk edit that can still be undone (24 hours), or `edit: null`. */
    bulkLast: (): Promise<BulkLastResponse> => this.request<BulkLastResponse>("GET", "/urls/bulk/last"),
  };

  /* ------------------------------------------------------------------ */
  /* Link tags                                                           */
  /* ------------------------------------------------------------------ */

  /** Link tags: labels on links (`tags` on create and update, a filter on list). */
  tags = {
    /** The account's link tags (with how many links carry each) and the colors to pick from. */
    list: (): Promise<LinkTagListResponse> => this.request<LinkTagListResponse>("GET", "/tags"),

    /** A new tag; a name that is a tag already answers that tag. */
    create: (data: CreateLinkTagInput): Promise<LinkTagResponse> =>
      this.request<LinkTagResponse>("POST", "/tag/add", { body: data }),

    /** Rename a tag or change its color. */
    update: async (id: number | string, data: UpdateLinkTagInput): Promise<LinkTagResponse> =>
      this.request<LinkTagResponse>("PUT", `/tag/${wholeId("Tag id", id)}/update`, { body: data }),

    /** Delete a tag: it comes off every link (the links stay). */
    delete: async (id: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", `/tag/${wholeId("Tag id", id)}/delete`),
  };

  /* ------------------------------------------------------------------ */
  /* Webhooks                                                            */
  /* ------------------------------------------------------------------ */

  /** Webhooks: LinkTwin POSTs each event (a new link, a click and more) to your server, signed. */
  webhooks = {
    /** The account's webhooks and the most it can have. */
    list: (): Promise<WebhookListResponse> => this.request<WebhookListResponse>("GET", "/webhooks"),

    get: async (id: number | string): Promise<WebhookResponse> =>
      this.request<WebhookResponse>("GET", `/webhooks/${wholeId("Webhook id", id)}`),

    /** A new webhook. The answer carries its signing secret: the only time it is shown. */
    create: (data: CreateWebhookInput): Promise<CreateWebhookResponse> =>
      this.request<CreateWebhookResponse>("POST", "/webhooks", { body: data }),

    delete: async (id: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", `/webhooks/${wholeId("Webhook id", id)}`),

    /**
     * Send a test event to the webhook's address now. A delivery that fails is an answer
     * (`data.delivered` false, with your server's status), not an error.
     */
    test: async (id: number | string): Promise<WebhookTestResponse> => {
      const path = `/webhooks/${wholeId("Webhook id", id)}/test`;
      try {
        return await this.request<WebhookTestResponse>("POST", path);
      } catch (err) {
        const body = err instanceof LinkTwinApiError ? (err.body as Partial<WebhookTestResponse> | undefined) : undefined;
        if (body && typeof body.data?.delivered === "boolean" && err instanceof LinkTwinApiError && err.status !== 404) {
          return body as WebhookTestResponse;
        }
        throw err;
      }
    },

    /** Every event a webhook can take, with what its data looks like. */
    events: (): Promise<WebhookEventsResponse> => this.request<WebhookEventsResponse>("GET", "/webhooks/events"),

    /** The latest events of one kind (samples while there are none yet); limit 1 to 25, default 3. */
    recent: async (event: string, limit?: number): Promise<WebhookRecentResponse> =>
      this.request<WebhookRecentResponse>("GET", `/webhooks/events/${eventName(event)}/recent`, { query: { limit } }),
  };

  /* ------------------------------------------------------------------ */
  /* Domains                                                             */
  /* ------------------------------------------------------------------ */

  domains = {
    list: (params: { limit?: number; page?: number } = {}): Promise<DomainListResponse> =>
      this.request<DomainListResponse>("GET", "/domains", { query: params }),

    create: (data: CreateDomainInput): Promise<{ error: number | string; id: number }> =>
      this.request("POST", "/domain/add", { body: data }),

    update: async (id: number | string, data: UpdateDomainInput): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("PUT", `/domain/${wholeId("Domain id", id)}/update`, { body: data }),

    delete: async (id: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", `/domain/${wholeId("Domain id", id)}/delete`),
  };

  /* ------------------------------------------------------------------ */
  /* Pixels                                                              */
  /* ------------------------------------------------------------------ */

  pixels = {
    list: (params: { limit?: number; page?: number } = {}): Promise<PixelListResponse> =>
      this.request<PixelListResponse>("GET", "/pixels", { query: params }),

    get: async (
      id: number | string,
      params: { limit?: number; page?: number } = {},
    ): Promise<{ error: number | string; data: { pixel: Pixel; links: unknown[] } & Record<string, unknown> }> =>
      this.request("GET", `/pixel/${wholeId("Pixel id", id)}`, { query: params }),

    create: (data: CreatePixelInput): Promise<{ error: number | string; id: number }> =>
      this.request("POST", "/pixel/add", { body: data }),

    update: async (id: number | string, data: UpdatePixelInput): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("PUT", `/pixel/${wholeId("Pixel id", id)}/update`, { body: data }),

    delete: async (id: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", `/pixel/${wholeId("Pixel id", id)}/delete`),

    assignLinks: async (
      id: number | string,
      data: BulkAssignInput,
    ): Promise<{ error: number | string; pixel_id: number; added: number[]; removed: number[]; errors: unknown[] }> =>
      this.request("POST", `/pixel/${wholeId("Pixel id", id)}/links`, { body: data }),
  };

  /* ------------------------------------------------------------------ */
  /* QR codes                                                            */
  /* ------------------------------------------------------------------ */

  qr = {
    list: (params: { limit?: number; page?: number } = {}): Promise<QrListResponse> =>
      this.request<QrListResponse>("GET", "/qr", { query: params }),

    get: async (id: number | string): Promise<{ error: number | string; details: Record<string, unknown>; data: Record<string, unknown> }> =>
      this.request("GET", `/qr/${wholeId("QR code id", id)}`),

    create: (data: CreateQrInput): Promise<{ error: number | string; id: number; link: string }> =>
      this.request("POST", "/qr/add", { body: data }),

    update: async (id: number | string, data: UpdateQrInput): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("PUT", `/qr/${wholeId("QR code id", id)}/update`, { body: data }),

    delete: async (id: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", `/qr/${wholeId("QR code id", id)}/delete`),
  };

  /* ------------------------------------------------------------------ */
  /* Collections                                                         */
  /* ------------------------------------------------------------------ */

  collections = {
    list: (params: { limit?: number; page?: number } = {}): Promise<CollectionListResponse> =>
      this.request<CollectionListResponse>("GET", "/collections", { query: params }),

    get: async (
      id: number | string,
      params: { limit?: number; page?: number } = {},
    ): Promise<{ error: number | string; data: { items: unknown[] } & Record<string, unknown> }> =>
      this.request("GET", `/collection/${wholeId("Collection id", id)}`, { query: params }),

    create: (
      data: CreateCollectionInput,
    ): Promise<{ error: number | string; id: number } & Partial<Collection>> =>
      this.request("POST", "/collection/add", { body: data }),

    update: async (id: number | string, data: UpdateCollectionInput): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("PUT", `/collection/${wholeId("Collection id", id)}/update`, { body: data }),

    assign: async (collectionId: number | string, linkId: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>(
        "POST",
        `/collection/${wholeId("Collection id", collectionId)}/assign/${wholeId("Link id", linkId)}`,
      ),

    assignLinks: async (
      id: number | string,
      data: BulkAssignInput,
    ): Promise<{ error: number | string; collection_id: number; added: number[]; removed: number[]; errors: unknown[] }> =>
      this.request("POST", `/collection/${wholeId("Collection id", id)}/links`, { body: data }),

    delete: async (id: number | string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", `/collection/${wholeId("Collection id", id)}/delete`),
  };

  /* ------------------------------------------------------------------ */
  /* Statistics                                                          */
  /* ------------------------------------------------------------------ */

  stats = {
    dashboard: (params: DashboardStatsParams = {}): Promise<StatsResponse> =>
      this.request<StatsResponse>("GET", "/statistics/dashboard", { query: { ...params } }),

    detailed: (params: DetailedStatsParams = {}): Promise<StatsResponse> =>
      this.request<StatsResponse>("GET", "/statistics/detailed", {
        query: { ...params, collections: params.collections },
      }),

    link: async (idOrShortUrl: string | number, timezone?: string): Promise<StatsResponse> =>
      this.request<StatsResponse>("GET", `/statistics/link/${linkRef(idOrShortUrl)}`, { query: { timezone } }),

    dayTrend: (params: DashboardStatsParams = {}): Promise<StatsResponse> =>
      this.request<StatsResponse>("GET", "/statistics/daytrend", { query: { ...params } }),
  };

  /* ------------------------------------------------------------------ */
  /* Account                                                             */
  /* ------------------------------------------------------------------ */

  account = {
    get: (): Promise<AccountInfoResponse> => this.request<AccountInfoResponse>("GET", "/account"),

    updateSettings: (data: AccountSettingsInput): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("PUT", "/account/settings", { body: data }),

    switchWorkspace: (workspaceToken: string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("PUT", "/account/workspace", {
        body: { workspace_token: workspaceToken },
      }),

    /** Permanently delete the account. Irreversible: use with extreme care. */
    delete: (reason?: string): Promise<SimpleMessageResponse> =>
      this.request<SimpleMessageResponse>("DELETE", "/account", {
        body: reason ? { reason } : undefined,
      }),
  };
}
