/**
 * The step of this tab's history that a link back to `href` means: the page this one was opened from, when that is the one, with
 * whatever filters and pages it had. Steps within this page do not count. Null for the staff's lists, which do not read
 * themselves again after Back, and for the form of an invite, which would be the old one.
 */
export function stepTo(href: string) {
  const { navigation } = window as { navigation?: Navigation };
  const now = navigation?.currentEntry;
  if (!now || /^\/(admin|seller\/invite)(\/|$|\?)/.test(href)) return null;
  const pathOf = (address: string) => new URL(address, location.origin).pathname;
  const before = navigation.entries().slice(0, now.index).reverse().find(({ url }) => !url || pathOf(url) !== location.pathname);
  return before?.url && pathOf(before.url) === pathOf(href) ? before.key : null;
}

/** The step of this tab's history the browser stands on, the same after Back. "" in a browser that does not tell. */
export const stepNow = () => (window as { navigation?: Navigation }).navigation?.currentEntry?.key ?? "";
