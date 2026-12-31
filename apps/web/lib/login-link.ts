/** `page`, which then leads on to `next`. */
export const withNext = (page: string, next: string) => (next ? `${page}${page.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}` : page);

/** The login page, which then leads back to `path`. */
export const loginFor = (path: string) => withNext("/login", path);

/** For a page of our own that cannot be shown before somebody has logged in again, see app/login/again/route.ts. */
export const logInAgainFor = (path: string) => withNext("/login/again", path);
