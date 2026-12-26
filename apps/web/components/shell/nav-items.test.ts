import { describe, expect, it } from "vitest";
import { navItems } from "./nav-items";

const labels = (items: ReturnType<typeof navItems>) => items.map((item) => item.label);
const active = (items: ReturnType<typeof navItems>, path: string) => items.filter((item) => item.isActive(path)).map((item) => item.label);

describe("signed-in navigation", () => {
  it("shows each role only its own places", () => {
    expect(labels(navItems(["BUYER"], true))).toEqual(["Map", "Invites", "Messages", "Profile"]);
    expect(labels(navItems(["SELLER"], true))).toEqual(["Map", "Saved", "Homes", "Invites", "Messages"]);
    expect(labels(navItems(["ADMIN"], true))).toEqual(["Map", "Saved", "Admin"]);
  });

  it("leaves Messages out while messaging is off for the account", () => {
    expect(labels(navItems(["BUYER", "SELLER"], false))).not.toContain("Messages");
  });

  it("keeps a phone at five tabs and moves the rest to the account menu", () => {
    const items = navItems(["BUYER", "SELLER", "ADMIN"], true);
    expect(labels(items)).toEqual(["Map", "Saved", "Homes", "Invites", "Messages", "Profile", "Admin"]);
    expect(labels(items.filter((item) => item.phoneExtra))).toEqual(["Saved", "Admin"]);
  });

  it("opens the side of Invites the person has", () => {
    expect(navItems(["BUYER", "SELLER"], true).find((item) => item.label === "Invites")?.href).toBe("/buyer/invites");
    expect(navItems(["SELLER"], true).find((item) => item.label === "Invites")?.href).toBe("/seller/invites");
  });

  it("highlights exactly one place on every page", () => {
    const items = navItems(["BUYER", "SELLER", "ADMIN"], true);
    expect(active(items, "/")).toEqual(["Map"]);
    expect(active(items, "/buyers/abc")).toEqual(["Map"]);
    expect(active(items, "/seller/invite/abc")).toEqual(["Map"]);
    expect(active(items, "/seller/invites")).toEqual(["Invites"]);
    expect(active(items, "/seller/properties/abc/edit")).toEqual(["Homes"]);
    expect(active(items, "/messages/abc")).toEqual(["Messages"]);
    expect(active(items, "/negotiations/abc")).toEqual(["Messages"]);
    expect(active(items, "/tours")).toEqual(["Messages"]);
    expect(active(items, "/admin/reports")).toEqual(["Admin"]);
    expect(active(items, "/account")).toEqual([]);
  });
});
