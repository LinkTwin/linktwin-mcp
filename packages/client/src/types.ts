/**
 * TypeScript types for the LinkTwin API.
 *
 * Request/response shapes mirror the canonical API contract documented at
 * `/developers` (backed by `app/config/api.php`). Optional fields are marked
 * optional; objects that the API returns with extra/dynamic keys use index
 * signatures so they stay forward-compatible.
 */

export interface LinkTwinClientOptions {
  /**
   * The user's API key (the Bearer token shown on the LinkTwin Settings page).
   * Falls back to the `LINKTWIN_API_KEY` environment variable.
   */
  apiKey?: string;
  /**
   * Site root, `https://linktw.in` (another LinkTwin address only for testing).
   * The `/api` prefix is appended automatically. A trailing `/api` is also
   * accepted and de-duplicated. Falls back to `LINKTWIN_BASE_URL`, then to
   * `https://linktw.in`.
   */
  baseUrl?: string;
  /** Request timeout in milliseconds. Default: 30000. */
  timeout?: number;
  /** Custom fetch implementation (defaults to the global `fetch`). */
  fetch?: typeof fetch;
  /**
   * Extra headers to send with every request. Pass a function to compute them
   * per request, e.g. when a value is only known after the client is built.
   */
  headers?: Record<string, string> | (() => Record<string, string>);
}

/* ------------------------------------------------------------------ */
/* Link targeting building blocks                                      */
/* ------------------------------------------------------------------ */

export interface GeoTarget {
  /** Full country name, e.g. "United States", "Canada". */
  location: string;
  /** Destination URL for this country (or country+state). */
  link: string;
  /** Optional state/region within the country, e.g. "California". */
  state?: string;
}

export interface DeviceTarget {
  /** Device name, e.g. "iPhone", "Android". */
  device: string;
  link: string;
}

export interface LanguageTarget {
  /** Language code, e.g. "en", "fr". */
  language: string;
  link: string;
}

export interface AbTestVariant {
  link: string;
  /** Weight of this variant (0-100). */
  percent?: number;
}

export interface UrlParameter {
  name: string;
  value: string;
}

/* ------------------------------------------------------------------ */
/* Links: requests                                                    */
/* ------------------------------------------------------------------ */

export interface CreateLinkInput {
  /** (required) Long URL to shorten. */
  url: string;
  /** Custom alias instead of a random one. */
  custom?: string;
  /** Password protection. */
  password?: string;
  /** Branded domain (must already be added to the account). */
  domain?: string;
  /** Expiration timestamp, e.g. "2025-12-31 23:59:59". */
  expiry?: string;
  /** Maximum clicks before the link expires. */
  clicklimit?: number;
  /** URL to redirect to once the link expires. */
  expirationredirect?: string;
  /** Internal note (not visible to visitors). */
  note?: string;
  /** Dashboard-only label for organizing the link. */
  display_title?: string;
  /** og:title override. */
  metatitle?: string;
  /** og:description override. */
  metadescription?: string;
  /** og:image: a public .jpg/.jpeg/.png URL (file upload not supported by this client). */
  metaimage?: string;
  /** Pixel IDs or names (use all IDs or all names, not mixed). */
  pixels?: Array<number | string>;
  /** Collection IDs or names (use all IDs or all names, not mixed). */
  collections?: Array<number | string>;
  /** Geo targeting rules. */
  geotarget?: GeoTarget[];
  /** Device targeting rules. */
  devicetarget?: DeviceTarget[];
  /** Language targeting rules. */
  languagetarget?: LanguageTarget[];
  /** A/B testing variants. */
  abtesting?: AbTestVariant[];
  /** Extra URL parameters appended on redirect. */
  parameters?: UrlParameter[];
  /** Set to 1 to override account-wide bridge/interstitial settings. */
  bridge_override?: 0 | 1;
  /** (requires bridge_override=1) 1 to show the bridge page, 0 to redirect fast. */
  bridge_page?: 0 | 1;
  /** (requires bridge_override=1) 1 to auto-redirect after a delay. */
  bridge_auto_redirect?: 0 | 1;
  /** (requires bridge_override=1) Auto-redirect delay in seconds (1-30). */
  bridge_redirect_delay?: number;
  /** (requires bridge_override=1) 1 to escape in-app browsers when app not installed. */
  escape_inapp_browser?: 0 | 1;
  /**
   * Link tags: ids or names (GET /tags). A name that is not a tag yet becomes one. On
   * update it replaces the link's tags; `[]` or `null` removes them all.
   */
  tags?: Array<number | string>;
}

/**
 * Update payload. Send only the fields you want to change. Array fields are a
 * full replacement (send `[]` to clear). Scalars accept `null` to clear.
 */
export type UpdateLinkInput = {
  [K in keyof CreateLinkInput]?: CreateLinkInput[K] | null;
};

export interface ListLinksParams {
  /** Results per page (default 15). */
  limit?: number;
  page?: number;
  /** date | date_desc | date_asc | clicks_desc | clicks_asc | name_asc | name_desc */
  order?: string;
  /** Search by alias, custom alias, URL, meta/custom title or description. */
  search?: string;
  /** Filter from date (Y-m-d or ISO 8601). */
  date_from?: string;
  /** Filter to date (Y-m-d or ISO 8601). */
  date_to?: string;
  /** Filter by collection IDs or names. */
  collections?: Array<number | string>;
  /** Only links with these tags: ids or names, a list or one text with commas. */
  tags?: Array<number | string> | string;
  /** With `tags`: "any" (default, one of them) or "all" (every one). */
  tags_mode?: "any" | "all";
  /** Timezone for date fields in the response (e.g. "America/New_York"). */
  timezone?: string;
}

/* ------------------------------------------------------------------ */
/* Links: responses                                                   */
/* ------------------------------------------------------------------ */

export interface CollectionRef {
  id: number;
  name: string;
  description?: string | null;
  color?: string | null;
}

export interface PixelRef {
  id: number;
  type: string;
  name: string;
  tag: string;
}

/** A link tag as links carry it. */
export interface LinkTagRef {
  id: number;
  name: string;
  /** Hex color, e.g. "#2563eb". */
  color: string;
}

export interface LinkSummary {
  id: number;
  alias: string;
  shorturl: string;
  longurl: string;
  clicks: number;
  uniqueclicks: number;
  title: string | null;
  description: string | null;
  display_title: string | null;
  custom_title: string | null;
  custom_description: string | null;
  metaimage: string | null;
  collections: CollectionRef[];
  pixels: PixelRef[];
  /** The link's tags ([] for none). */
  tags?: LinkTagRef[];
  date: string;
  missedclicks?: number;
  // The list endpoint may return additional fields not enumerated here.
  [key: string]: unknown;
}

export interface LinkUsage {
  clicks: number;
  clicks_limit: number;
  clicks_reset_days: number;
  missed_clicks?: number;
}

/** Paid plans with a click allowance or a fair-use alert (list endpoint, additive). Never blocks a link. */
export interface ClickAllowanceUsage {
  limit: number | null;        // null = unlimited (fair-use plan)
  fair_use: number | null;
  used: number;
  state: string;               // normal | warned | reached | grace | paused | unlimited
  resets_on: string;           // Y-m-d
  app_open_paused: boolean;    // past 120%: links go to the website instead of the app
}

export interface LinkListResponse {
  error: number | string;
  data: {
    result: number;
    perpage: number;
    currentpage: number;
    nextpage: number | null;
    maxpage: number;
    urls: LinkSummary[];
    usage?: LinkUsage;
    click_allowance?: ClickAllowanceUsage;
  };
}

export interface LinkDetails {
  id: number;
  alias: string;
  shorturl: string;
  longurl: string;
  domain: string;
  title: string | null;
  description: string | null;
  display_title: string | null;
  custom_title: string | null;
  custom_description: string | null;
  note: string | null;
  pass: boolean;
  location?: Record<string, Record<string, string>>;
  device?: Record<string, string>;
  languagetarget?: Record<string, string>;
  parameters?: Record<string, string>;
  expiry: string | null;
  clicklimit: number | null;
  expirationredirect: string | null;
  abtesting?: Array<{ percent: number; link: string; count?: number }>;
  metaimage: string | null;
  date: string;
  collections: CollectionRef[];
  pixels: PixelRef[];
  /** The link's tags ([] for none). */
  tags?: LinkTagRef[];
  [key: string]: unknown;
}

export interface LinkStatsBlock {
  clicks: number;
  uniqueClicks: number;
  missedClicks?: number;
  topCountries?: unknown;
  topReferrers?: unknown;
  topBrowsers?: unknown;
  topOs?: unknown;
  socialCount?: Record<string, number>;
  [key: string]: unknown;
}

export interface LinkDetailResponse {
  error: number | string;
  id: number;
  details: LinkDetails;
  data?: LinkStatsBlock;
}

export interface LinkMutationResponse {
  error: number | string;
  // The create endpoint returns id as a string; update returns it as a number.
  id: number | string;
  shorturl: string;
  title: string | null;
  description: string | null;
  /** The link's tags after the change. */
  tags?: LinkTagRef[];
}

export interface SimpleMessageResponse {
  error: number | string;
  message: string;
  [key: string]: unknown;
}

export interface BulkDeleteResponse {
  error: number | string;
  deleted: number[];
  errors: unknown[];
}

/* ------------------------------------------------------------------ */
/* Links: bulk edit                                                    */
/* ------------------------------------------------------------------ */

/**
 * What a bulk edit changes: destination (a new address), replace (text in the
 * addresses), utm (UTM parameters), domain, expiry, clicklimit, pixels_add /
 * pixels_remove, collection_add / collection_remove, tags_add / tags_remove.
 */
export type BulkEditOp =
  | "destination"
  | "replace"
  | "utm"
  | "domain"
  | "expiry"
  | "clicklimit"
  | "pixels_add"
  | "pixels_remove"
  | "collection_add"
  | "collection_remove"
  | "tags_add"
  | "tags_remove";

/** A bulk edit: the op and its fields (only the ones of that op count). */
export interface BulkEditChange {
  op: BulkEditOp;
  /** destination: the new address. */
  url?: string;
  /** replace: the text to find in each address. */
  find?: string;
  /** replace: what it becomes ("" removes it). */
  replace?: string;
  /** replace: capitals count (default false). */
  match_case?: boolean;
  /** utm: "add" (keep the ones there, default) or "replace" (only these). */
  utm_mode?: "add" | "replace";
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  /** domain: one of the account's domains. */
  domain?: string;
  /** expiry: "YYYY-MM-DD HH:MM" in the account's time zone; "" clears it. */
  expiry?: string;
  /** clicklimit: the most clicks; 0 or "" clears it. */
  clicklimit?: number | "";
  /** pixels_add / pixels_remove: pixel ids. */
  pixels?: number[];
  /** collection_add / collection_remove: the collection id. */
  collection?: number;
  /** tags_add / tags_remove: tag names or ids (tags_add makes new names). */
  tags?: Array<string | number>;
}

/** A link a bulk edit cannot change, or could not. */
export interface BulkEditIssue {
  id: number;
  short: string;
  message: string;
}

/** POST /urls/bulk/preview: what would change, nothing saved. */
export interface BulkPreviewResponse {
  error: number | string;
  data: {
    op: BulkEditOp | string;
    /** The change in words. */
    label: string;
    /** Ids sent. */
    selected: number;
    /** Of those, the account's links. */
    found: number;
    /** Links that would change. */
    changing: number;
    /** Links already like that. */
    unchanged: number;
    /** Links that cannot change (issues has the first ones). */
    problems: number;
    /** The ids that would change: what apply takes. */
    ids: number[];
    /** A few links, before and after. */
    samples: Array<{ id: number; short: string; title: string; before: string; after: string }>;
    issues: BulkEditIssue[];
    /** The most ids one apply call takes for this op. */
    chunk: number;
  };
}

/** A security check stopped a new address. */
export interface BulkEditFlagged {
  url: string;
  source: string;
}

/** POST /urls/bulk/apply: one chunk of the change. */
export interface BulkApplyResponse {
  error: number | string;
  data: {
    /** The change's id: send it with the next chunks, and to undo. */
    edit_id: number;
    changed: number[];
    unchanged: number[];
    failed: BulkEditIssue[];
    flagged: BulkEditFlagged | null;
  };
}

/** The whole change, from `links.bulkEdit()`. */
export interface BulkEditResult {
  /** The change's id for undo (null when nothing changed). */
  edit_id: number | null;
  op: string;
  label: string;
  changed: number[];
  unchanged: number[];
  failed: BulkEditIssue[];
  flagged: BulkEditFlagged | null;
  /** Ids not sent because an error stopped the change part way ([] when it ran to the end). */
  skipped: number[];
  /** The error that stopped the change part way, or null. What changed before it stays (and can be undone). */
  stopped: string | null;
  /** The preview it started from. */
  preview: BulkPreviewResponse["data"];
}

export interface BulkEditOptions {
  /** Called after each chunk: the ids done so far, of how many. */
  onChunk?: (progress: { done: number; total: number; answer: BulkApplyResponse["data"] }) => void;
}

/** POST /urls/bulk/undo: one call (25 links). */
export interface BulkUndoResponse {
  error: number | string;
  message?: string;
  data: {
    edit_id: number;
    restored: number;
    /** Links edited since: they keep the newer values. */
    kept: number;
    /** Links left to put back: call again while above 0. */
    remaining: number;
    done: boolean;
    issues: BulkEditIssue[];
  };
}

/** The whole undo, from `links.bulkUndoAll()`. */
export interface BulkUndoResult {
  edit_id: number | null;
  message: string;
  restored: number;
  kept: number;
  remaining: number;
  done: boolean;
  issues: BulkEditIssue[];
  /** How many undo calls it took. */
  calls: number;
}

/** GET /urls/bulk/last: the change that can still be undone (24 hours), or null. */
export interface BulkLastResponse {
  error: number | string;
  data: {
    edit: { id: number; op: string; label: string; changed: number; created_at: string; expires_at: string } | null;
  };
}

/* ------------------------------------------------------------------ */
/* Link tags                                                           */
/* ------------------------------------------------------------------ */

export interface LinkTag extends LinkTagRef {
  /** How many links carry it (in the list). */
  links?: number;
}

export interface LinkTagListResponse {
  error: number | string;
  data: {
    tags: LinkTag[];
    /** The colors to pick from (hex). */
    colors: string[];
  };
}

export interface LinkTagResponse {
  error: number | string;
  message: string;
  data: { tag: LinkTag };
}

export interface CreateLinkTagInput {
  name: string;
  /** Hex color (default: one from its name). */
  color?: string;
}

export interface UpdateLinkTagInput {
  name?: string;
  color?: string;
}

/* ------------------------------------------------------------------ */
/* Webhooks                                                            */
/* ------------------------------------------------------------------ */

/** Which links a webhook hears about (empty: all). */
export interface WebhookFilters {
  /** link.created and link.clicked: only these links. */
  link_ids?: number[];
  /** link.created and link.clicked: only links in these collections. */
  collection_ids?: number[];
}

export interface Webhook {
  id: number;
  name: string;
  url: string;
  events: string[];
  filters: WebhookFilters;
  /** active, or disabled (after too many failures, or by hand). */
  status: string;
  /** Where it was made: dashboard, api, zapier, make. */
  source: string;
  /** Failed deliveries in a row. */
  failures: number;
  disabled_reason: string | null;
  disabled_at: string | null;
  last_delivery_at: string | null;
  last_status: number | null;
  created_at: string;
  [key: string]: unknown;
}

export interface WebhookListResponse {
  error: number | string;
  data: {
    result: number;
    /** The most webhooks an account can have. */
    limit: number;
    webhooks: Webhook[];
  };
}

export interface WebhookResponse {
  error: number | string;
  data: Webhook;
}

export interface CreateWebhookInput {
  /** The address that gets each event (an https POST, signed). */
  url: string;
  /** Event names (GET /webhooks/events), e.g. ["link.created", "link.clicked"]. */
  events: string[];
  name?: string;
  filters?: WebhookFilters;
}

export interface CreateWebhookResponse {
  error: number | string;
  /** The webhook and its signing secret: the only time the secret is shown. */
  data: Webhook & { secret: string };
}

export interface WebhookTestResponse {
  error: number | string;
  message: string;
  data: {
    delivered: boolean;
    /** Your server's HTTP status (0 when it did not answer). */
    status: number;
    duration_ms: number;
  };
}

export interface WebhookEvent {
  event: string;
  name: string;
  description: string;
  /** What its data looks like. */
  sample: Record<string, unknown>;
}

export interface WebhookEventsResponse {
  error: number | string;
  data: { events: WebhookEvent[] };
}

export interface WebhookRecentResponse {
  error: number | string;
  data: {
    event: string;
    /** True when there are no real events yet and these are samples. */
    sample: boolean;
    events: Array<Record<string, unknown>>;
  };
}

/* ------------------------------------------------------------------ */
/* Domains                                                             */
/* ------------------------------------------------------------------ */

export interface Domain {
  id: number | string;
  domain: string;
  redirectroot: string | null;
  redirect404: string | null;
  isStandard: boolean;
}

export interface DomainListResponse {
  error: number | string;
  data: {
    result: number;
    perpage: number;
    currentpage: number;
    nextpage: number | null;
    maxpage: number;
    domains: Domain[];
  };
}

export interface CreateDomainInput {
  /** Branded domain including http:// or https://. */
  domain: string;
  /** Root redirect when someone visits the bare domain. */
  redirectroot?: string;
  /** Custom 404 redirect. */
  redirect404?: string;
}

export interface UpdateDomainInput {
  redirectroot?: string | null;
  redirect404?: string | null;
}

/* ------------------------------------------------------------------ */
/* Pixels                                                              */
/* ------------------------------------------------------------------ */

export interface Pixel {
  id: number;
  type: string;
  name: string;
  tag: string;
  event: string | null;
  date: string;
}

export interface PixelListResponse {
  error: number | string;
  data: {
    result: number;
    perpage: number;
    currentpage: number;
    nextpage: number | null;
    maxpage: number;
    pixels: Pixel[];
  };
}

export interface CreatePixelInput {
  /** Pixel type, e.g. "fbpixel", "gtmpixel". */
  type: string;
  name: string;
  tag: string;
  /** (Facebook only) extra standard event to fire, e.g. "Lead", "Purchase". */
  event?: string;
}

export interface UpdatePixelInput {
  name?: string;
  tag: string;
  event?: string;
}

export interface BulkAssignInput {
  /** Link IDs to add. */
  add?: number[];
  /** Link IDs to remove. */
  remove?: number[];
}

/* ------------------------------------------------------------------ */
/* QR codes                                                            */
/* ------------------------------------------------------------------ */

export interface QrCode {
  id: number;
  link: string;
  scans: number;
  name: string;
  date: string;
}

export interface QrListResponse {
  error: number | string;
  data: {
    result: number;
    perpage: number;
    currentpage: number;
    nextpage: number | null;
    maxpage: number;
    qrs: QrCode[];
  };
}

export interface CreateQrInput {
  /** text | vcard | link | email | phone | sms | wifi */
  type: string;
  /** Data embedded in the QR code (string or structured, depending on type). */
  data: string | Record<string, unknown>;
  /** Background color, e.g. "rgb(255,255,255)". */
  background?: string;
  /** Foreground color, e.g. "rgb(0,0,0)". */
  foreground?: string;
  /** Logo URL (png or jpg). */
  logo?: string;
}

export interface UpdateQrInput {
  data: string | Record<string, unknown>;
  background?: string;
  foreground?: string;
  logo?: string;
}

/* ------------------------------------------------------------------ */
/* Collections                                                         */
/* ------------------------------------------------------------------ */

export interface Collection {
  id: number;
  name: string;
  description: string | null;
  color: string | null;
  public: boolean;
  rotator: boolean | string;
  list?: string;
  starred: boolean;
  views?: number;
  clicks?: number;
}

export interface CollectionListResponse {
  error: number | string;
  data: {
    result: number;
    perpage: number;
    currentpage: number;
    nextpage: number | null;
    maxpage: number;
    collections: Collection[];
  };
}

export interface CreateCollectionInput {
  name: string;
  slug?: string;
  description?: string;
  color?: string;
  public?: boolean;
  starred?: boolean;
}

export interface UpdateCollectionInput {
  name?: string;
  slug?: string;
  description?: string;
  color?: string;
  public?: boolean;
  starred?: boolean;
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

export interface DashboardStatsParams {
  /** 1d | 1w | 1m | 1y | max (default 1m). */
  period?: string;
  /** Timezone, e.g. "America/New_York". */
  timezone?: string;
}

export interface DetailedStatsParams {
  /** 1d | 7d | 30d | max | custom (default 30d). */
  date_range?: string;
  /** Required when date_range = custom. */
  start_date?: string;
  end_date?: string;
  collection_id?: number;
  collections?: Array<number | string>;
  timezone?: string;
}

export interface StatsResponse {
  error: number | string;
  data: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Account                                                             */
/* ------------------------------------------------------------------ */

export interface AccountInfoResponse {
  error: number | string;
  data: {
    user_id: number;
    email: string;
    current_plan: string;
    expiry_date: string | null;
    expired: string;
    limits: Record<string, unknown>;
    usage: Record<string, unknown>;
    settings: Record<string, unknown>;
    available_workspaces?: Array<{ token: string; name: string; is_preferred: boolean }>;
    [key: string]: unknown;
  };
}

export interface AccountSettingsInput {
  /** Default shortening domain (must be one of the account's domains). */
  default_domain?: string;
  /** Timezone identifier, e.g. "Europe/London". */
  timezone?: string;
}
