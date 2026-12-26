/** Everything about a person or a home. Nobody sees it before they have logged in, and no search engine keeps it. */
export const PRIVATE_PAGES = ["/account", "/admin", "/buyer", "/buyers", "/messages", "/negotiations", "/notifications", "/saved", "/seller", "/tours"];

export const isPrivatePage = (pathname: string) => PRIVATE_PAGES.some((root) => pathname === root || pathname.startsWith(`${root}/`));
