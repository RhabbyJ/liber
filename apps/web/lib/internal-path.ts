/** The page behind a link, without the place on it: "/buyer/badges#funds" and "/buyer/badges" are opened by the same visit. */
export const pageOf = (href: string) => href.split("#", 1)[0]!;
