import { afterEach, describe, expect, it, vi } from "vitest";
import { stepTo } from "./history-step";

/** The browser stands on the last of these addresses, or on the one with this number. */
function standOn(urls: (string | null)[], at = urls.length - 1) {
  const entries = urls.map((url, index) => ({ index, key: `step-${index}`, url: url && `https://liber.test${url}` }));
  vi.stubGlobal("location", { origin: "https://liber.test", pathname: new URL(entries[at]!.url!).pathname });
  vi.stubGlobal("window", { navigation: { currentEntry: entries[at], entries: () => entries } });
}

describe("a link back", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is a step back to the list as it was, over the steps within the page", () => {
    standOn(["/", "/buyer/invites?show=past&steps=2", "/buyer/invites/a", "/buyer/invites/a?photo=3", "/buyer/invites/a#fit"]);
    expect(stepTo("/buyer/invites")).toBe("step-1");
    standOn(["/seller/properties/h/edit?next=%2Fbuyers%2Fx", "/seller/properties/h"]);
    expect(stepTo("/seller/properties/h/edit")).toBe("step-0");
    // Later steps are not behind.
    standOn(["/buyer/invites?show=past", "/buyer/invites/a", "/buyer/invites"], 1);
    expect(stepTo("/buyer/invites")).toBe("step-0");
  });

  it("is a link like any other when the page was opened from somewhere else, or nobody knows from where", () => {
    standOn(["/buyer/invites", "/messages", "/buyer/invites/a"]);
    expect(stepTo("/buyer/invites")).toBeNull();
    standOn([null, "/buyer/invites/a"]);
    expect(stepTo("/buyer/invites")).toBeNull();
    standOn(["/buyer/invites/a"]);
    expect(stepTo("/buyer/invites")).toBeNull();
    vi.stubGlobal("window", {});
    expect(stepTo("/buyer/invites")).toBeNull();
  });

  it("never goes back to a list of the staff, or to the form of an invite", () => {
    standOn(["/admin/people?state=suspended", "/admin/people/x"]);
    expect(stepTo("/admin/people")).toBeNull();
    standOn(["/seller/invite/x", "/seller/properties/h/edit"]);
    expect(stepTo("/seller/invite/x")).toBeNull();
  });
});
