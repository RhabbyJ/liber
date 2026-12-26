/** How a list of buyers is shown. Everything is in the address, so it survives a reload and the way back. */
export type SavedView = {
  /** The seller's home they are compared with. */
  home?: string;
  /** The tab. Without it, the saved ones. */
  list?: "viewed";
  /** How many are shown, when it is more than the first page. */
  most?: number;
  sort?: "budget" | "fit";
};

/** How many a list starts with, and how many "Show more" adds. */
export const A_PAGE = 24;

/** `chosen`: the buyers picked for a comparison, in that order. */
export function savedHref({ home, list, most, sort }: SavedView, chosen: string[] = []) {
  const path = list ? `/saved/${list}` : "/saved";
  const query = Object.entries({ sort, home, most, compare: chosen.join() })
    .flatMap(([key, value]) => (value ? [`${key}=${value}`] : [])).join("&");
  return query ? `${path}?${query}` : path;
}

/** More do not fit beside each other, and nobody decides between more. */
export const MOST_COMPARED = 4;

/** `list` and `sort`: the tab they were chosen on and its order, for the way back. `only`: just what sets them apart. */
export const compareHref = (ids: string[], { home, list, only, sort }: Omit<SavedView, "most"> & { only?: boolean } = {}) =>
  `/saved/compare?ids=${ids.join()}${home ? `&home=${home}` : ""}${list ? `&from=${list}` : ""}${sort ? `&sort=${sort}` : ""}${only ? "&only=differences" : ""}`;

const ID = /^[0-9a-z-]{1,64}$/i;

/** The ids in an address, each once. Whose they are is for the server to say. */
export function idsIn(value: string | null | undefined) {
  return [...new Set((value ?? "").split(","))].filter((id) => ID.test(id));
}

/** The number in an address, never less than a page. */
export const mostIn = (value: string | undefined) => (/^\d{1,5}$/.test(value ?? "") ? Math.max(Number(value), A_PAGE) : A_PAGE);

/** The order in an address. */
export const sortIn = (value: string | undefined): SavedView["sort"] => (value === "budget" || value === "fit" ? value : undefined);

/** The tab in an address. */
export const listIn = (value: string | undefined): SavedView["list"] => (value === "viewed" ? value : undefined);
