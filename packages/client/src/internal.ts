/*
 * Pieces the client's modules share. Not part of the package's exports.
 */

export type QueryValue = string | number | boolean | Array<string | number> | undefined | null;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** This request's timeout in milliseconds (default: the client's). */
  timeout?: number;
}

/** The client's own request(): how edition.ts calls the API. */
export type Requester = <T>(method: string, path: string, options?: RequestOptions) => Promise<T>;

/** A whole-number id as a path segment; anything else is refused before any request (ids.ts). */
export { wholeId } from "./ids.js";
