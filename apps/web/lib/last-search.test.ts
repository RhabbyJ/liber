import { readSearch } from "@liber/validators";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepSearch, lastSearch } from "./last-search";

const tab = vi.hoisted(() => ({ person: "nora" }));
vi.mock("./whose-tab", () => ({ currentPerson: () => tab.person }));

class Kept {
  [key: string]: unknown;
  getItem(key: string) { return (this[key] as string | undefined) ?? null; }
  removeItem(key: string) { delete this[key]; }
  setItem(key: string, value: string) { this[key] = value; }
}
const leave = (address: string) => keepSearch(readSearch(address).query);

beforeEach(() => { tab.person = "nora"; vi.stubGlobal("localStorage", new Kept()); });
afterEach(() => vi.unstubAllGlobals());

it("is the search somebody left, without the piece of the map and the page", () => {
  expect(lastSearch()).toBe("/");
  leave("home=oak&beds=3&invited=no&map=-118.3,34,-118,34.3&page=4");
  expect(lastSearch()).toBe("/?home=oak&beds=3&invited=no");
  leave("map=-118.3,34,-118,34.3");
  expect(lastSearch()).toBe("/");
});

it("belongs to one person, and nothing stays of whoever logged out", () => {
  leave("beds=3");
  tab.person = "theo";
  expect(lastSearch()).toBe("/");
  tab.person = "";
  leave("beds=4");
  expect([lastSearch(), Object.keys(localStorage)]).toEqual(["/", []]);
});

it("is the plain map where nothing may be stored", () => {
  vi.stubGlobal("localStorage", undefined);
  leave("beds=3");
  expect(lastSearch()).toBe("/");
});
