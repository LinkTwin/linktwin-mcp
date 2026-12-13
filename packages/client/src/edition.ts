/*
 * Edition seam of @linktwin/client: an extension point for API groups added to
 * LinkTwinClient. This build adds none.
 */

import type { Requester } from "./internal.js";

/** The API groups this file adds to LinkTwinClient: none. */
export interface EditionApis {}

/** Builds the API groups this file adds to a new client (its request() passed in): none. */
export default function editionApis(_request: Requester): EditionApis {
  return {};
}
