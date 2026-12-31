import { describe, expect, it } from "vitest";
import { loginTitle } from "./what-for";

describe("the login", () => {
  it.each([
    ["/buyer/invites/abc", "see your invite"], ["/buyer/invites/compare?ids=a,b", "see your invites"], ["/buyer/invites?show=closed", "see your invites"], ["/seller/invites", "see your invites"],
    ["/messages/abc", "open your chat"], ["/messages", "see your messages"], ["/negotiations/abc", "open the letter"], ["/account/identity?next=/buyer/profile", "verify your ID"],
    ["/seller/properties/new", "add your home"], ["/seller/properties/abc/edit", "open your home"], ["/seller/properties", "see your homes"], ["/seller/invite/abc", "invite this buyer"],
  ])("says what it is for: %s", (next, words) => expect(loginTitle(next)).toBe(`Log in to ${words}`));

  it.each([null, "", "/", "/?area=pasadena", "/pricing", "/admin/people/abc", "https://example.com/messages", "//example.com/messages"])(
    "is only a login where there is nothing to say: %s", (next) => expect(loginTitle(next)).toBe("Log in"),
  );
});
