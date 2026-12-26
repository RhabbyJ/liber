import { afterEach, describe, expect, it, vi } from "vitest";
import { stepNow } from "../../lib/history-step";
import { leadsBack } from "./steps";

/** The browser stands on the last of these addresses. */
function standOn(...urls: (string | null)[]) {
  const entries = urls.map((url, index) => ({ index, key: `step-${index}`, url: url && `https://liber.test${url}` }));
  vi.stubGlobal("location", { origin: "https://liber.test" });
  vi.stubGlobal("window", { navigation: { currentEntry: entries.at(-1), entries: () => entries } });
}
const ways = (id: string) => ["/?area=pasadena", "/saved", "/buyers/maya?home=oak"].filter((href) => leadsBack(id, href));

describe("the way back from a buyer over another page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is the page they open over", () => {
    standOn("/saved", "/");
    expect(ways("maya")).toEqual(["/?area=pasadena"]); // about to open
    standOn("/", "/buyers/maya?home=oak");
    expect(ways("maya")).toEqual(["/?area=pasadena"]); // open, or Back returned to them
  });

  it("is the buyer they were opened from, or the page below when they took that one's place", () => {
    standOn("/", "/buyers/maya");
    expect(ways("omar")).toEqual(["/?area=pasadena", "/buyers/maya?home=oak"]);
    standOn("/", "/buyers/maya", "/buyers/omar");
    expect(ways("omar")).toEqual(["/buyers/maya?home=oak"]);
  });

  it("can be anything where the browser does not tell", () => {
    standOn(null, "/buyers/maya");
    expect(ways("maya")).toHaveLength(3);
    vi.stubGlobal("window", {});
    expect([ways("maya").length, stepNow()]).toEqual([3, ""]);
  });
});
