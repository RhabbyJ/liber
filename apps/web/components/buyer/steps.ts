/** One step in the history of this tab. */
type Step = { index: number; key: string; url: string | null };
type History = { currentEntry: Step | null; entries: () => Step[] };
/** Not every browser tells. */
const history = () => (window as { navigation?: History }).navigation;
const pathOf = (url: string) => new URL(url, location.origin).pathname;

/** A buyer who fills the whole page leads back to a list, never to the buyer before: two similar ones would lead to each other for ever. */
export const isList = (href: string) => !href.startsWith("/buyers/");

/**
 * Whether Back leads from this buyer, shown over another page, to `href`. While the buyer is drawn for the first time the
 * browser still stands on the page before: the one it opens over, or another buyer, who is followed or replaced.
 */
export function leadsBack(buyerProfileId: string, href: string) {
  const now = history()?.currentEntry;
  if (!now?.url) return true;
  const [here, before] = [pathOf(now.url), history()?.entries()[now.index - 1]?.url];
  const back = here === `/buyers/${buyerProfileId}` ? [before] : here.startsWith("/buyers/") ? [now.url, before] : [now.url];
  return back.some((url) => !url || pathOf(url) === pathOf(href));
}
