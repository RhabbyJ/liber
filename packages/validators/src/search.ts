// Saving searches.
import { z } from "zod";
import { valuesOf } from "./catalog";
import { ALERTS, readSearch, SEARCH_NAME_MAX } from "./search-query";
import { plainText, uuid } from "./text";

export * from "./search-query";

const searchName = plainText(SEARCH_NAME_MAX, { empty: "Give the search a name." });
const alert = z.enum(valuesOf(ALERTS), { error: "Choose how often to hear about new buyers." });

export const saveSearchInput = z.object({
  alert,
  name: searchName,
  /** The page's own address, in any order. */
  query: z.string().max(4_000).transform((text) => readSearch(text).query),
  /** Only when a deleted search comes back: when it was last opened, so its new buyers still count as new. */
  viewedAt: z.iso.datetime().transform((text) => new Date(text)).optional(),
});
export const savedSearchInput = z.object({ id: uuid });
export const changeSearchInput = z.object({ alert, id: uuid, name: searchName });
