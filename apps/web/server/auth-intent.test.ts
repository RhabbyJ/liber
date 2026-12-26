import { describe, expect, it } from "vitest";
import type { AppRole } from "./authz";
import { defaultPathForSessionUser, pastSignIn, pathForSignedInAuthIntent, sideNotTheirs } from "./auth-intent";

const goes = (roles: AppRole[], next?: string) => pathForSignedInAuthIntent({ roles }, { next });
const begins = (roles: AppRole[], next?: string) => pathForSignedInAuthIntent({ roles }, { first: true, next });

describe("where somebody lands after signing in", () => {
  it("is their own start page", () => {
    expect(goes(["BUYER"])).toBe("/buyer/profile");
    expect(goes(["SELLER"])).toBe("/seller/properties");
    expect(goes(["BUYER", "SELLER"])).toBe("/buyer/profile");
    expect(goes(["ADMIN"])).toBe("/admin");
  });

  it.each<[AppRole[], string]>([
    [["BUYER"], "/buyer/invites/abc?from=mail#home"], [["SELLER"], "/seller/properties/new"], [["BUYER"], "/buyers/profile-1"], [["SELLER"], "/buyers/profile-1"],
    [["ADMIN"], "/admin/documents"], [["SELLER"], "/?area=encino"], [["BUYER"], "/"], [["BUYER"], "/messages/123"], [["BUYER"], "/loginhelp"],
    // Not for them, and that page says so.
    [["SELLER"], "/buyer/invites/abc"], [["BUYER"], "/seller/properties"],
  ])("is where they were going: %s to %s", (roles, next) => expect(goes(roles, next)).toBe(next));

  it("is the open question for an account whose sign-up broke off, wherever they were going", () => {
    expect(defaultPathForSessionUser({ roles: [] })).toBe("/account");
    for (const next of ["/messages", "/buyers/profile-1", "/buyer/profile", "/"]) expect(goes([], next)).toBe("/account");
  });

  it.each(["/login", "/login?next=/messages", "/signup", "/signup/verify", "/forgot-password", "/reset-password?x=1", "/auth/confirm?token_hash=abc", "/auth/callback", "/logout"])(
    "is never a sign-in page: %s", (next) => expect(goes(["SELLER"], next)).toBe("/seller/properties"),
  );
});

describe("where somebody new begins", () => {
  it.each<[AppRole[], string | undefined, string]>([
    [["BUYER"], undefined, "/buyer/profile"], [["SELLER"], undefined, "/seller/properties/new"], [["BUYER", "SELLER"], undefined, "/buyer/profile"],
    // A buyer has nothing to do on the map yet, and nobody begins on the other side.
    [["BUYER"], "/", "/buyer/profile"], [["BUYER"], "/?area=encino&beds=3#list", "/buyer/profile?from=area%3Dencino%26beds%3D3"], [["BUYER"], "/seller/properties/new", "/buyer/profile"], [["SELLER"], "/buyer/badges", "/seller/properties/new"],
    [["SELLER"], "/?area=encino", "/?area=encino"], [["BUYER"], "/buyer/badges", "/buyer/badges"], [["BUYER", "SELLER"], "/seller/properties/new", "/seller/properties/new"], [["BUYER"], "/how-it-works", "/how-it-works"],
  ])("%s who came from %s: %s", (roles, next, page) => expect(begins(roles, next)).toBe(page));
});

describe("a page for guests, opened by somebody who is logged in", () => {
  it("leads on, and out of a dialog with a new document", () => {
    const buyer = { roles: ["BUYER" as const] };
    expect(pastSignIn(buyer, { next: "/messages", over: false })).toBe("/messages");
    expect(pastSignIn(buyer, { next: "/?beds=3", over: true })).toBe("/login/again?next=%2F%3Fbeds%3D3");
    expect(pastSignIn(buyer, { next: "", over: true })).toBe("/login/again");
  });

  it("knows the side that an account is not for", () => {
    expect([sideNotTheirs({ roles: ["BUYER"] }, "seller"), sideNotTheirs({ roles: ["BUYER"] }, "both")]).toEqual(["/seller/properties", "/seller/properties"]);
    expect([sideNotTheirs({ roles: ["SELLER"] }, "buyer"), sideNotTheirs({ roles: ["SELLER"] }, "both")]).toEqual(["/buyer/profile", "/buyer/profile"]);
    expect([sideNotTheirs({ roles: ["BUYER"] }, "buyer"), sideNotTheirs({ roles: ["BUYER"] }), sideNotTheirs({ roles: ["BUYER", "SELLER"] }, "both")]).toEqual([undefined, undefined, undefined]);
  });
});
