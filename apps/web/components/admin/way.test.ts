import { expect, it } from "vitest";
import { listPlace, wayTo } from "./way";

const [people, maya, letter, nora] = [
  { href: "/admin/people?q=maya", label: "People" }, { href: "/admin/people/1", label: "Maya Rivera" }, { href: "/admin/documents/2", label: "Pre-approval letter" },
  { href: "/admin/people/3", label: "Nora Ellison" },
];

it("leads back through what somebody went through, and never round in circles", () => {
  expect(wayTo(maya, [people]).at(-1)).toBe(people);
  expect(wayTo(letter, [people, maya]).at(-1)).toBe(maya);
  // From the letter to the same person again: that is the way back, and from there it goes on to the list.
  expect(wayTo(maya, [people, maya, letter])).toEqual([people]);
  expect(wayTo({ ...maya, href: "/admin/people/1?show=all" }, [people, maya, letter])).toEqual([people]);
  expect(wayTo(nora, [people, maya, letter]).at(-1)).toBe(letter);
  expect(wayTo(maya, [])).toEqual([]);
});

it("keeps the filters of a list, also in browsers without URLSearchParams.size", () => {
  const size = Object.getOwnPropertyDescriptor(URLSearchParams.prototype, "size")!;
  delete (URLSearchParams.prototype as { size?: number }).size;
  try {
    expect(listPlace("/admin/people", new URLSearchParams("state=suspended"))).toEqual({ href: "/admin/people?state=suspended", label: "People" });
    expect(listPlace("/admin/history", new URLSearchParams())).toEqual({ href: "/admin/history", label: "History" });
  } finally {
    Object.defineProperty(URLSearchParams.prototype, "size", size);
  }
});
