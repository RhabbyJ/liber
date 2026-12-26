import { describe, expect, it } from "vitest";
import { isPrivatePage, PRIVATE_PAGES } from "./private-page";

describe("private pages", () => {
  it.each(PRIVATE_PAGES)("asks for a login on %s and below, and not on a page that only begins like it", (path) => {
    expect([path, `${path}/`, `${path}/00000000-0000-4000-8000-000000000001`].every(isPrivatePage)).toBe(true);
    expect(isPrivatePage(`${path}-guide`)).toBe(false);
  });

  it("leaves the map, the guides and signing in to everybody", () => {
    expect(["/", "/how-it-works", "/login", "/login/again", "/signup", "/signup/verify", "/forgot-password", "/unsubscribe"].some(isPrivatePage)).toBe(false);
  });
});
