import { expect, it } from "vitest";
import type { HomeStatus } from "../server/homes/status";
import { agreedText, nextStep, statusText, type Agreement, type Asking, type MissingPart } from "./property-steps";

const step = (status: HomeStatus, missing: MissingPart[], search = true) => nextStep({ homeId: "h1", missing, search, status })?.label ?? null;
const review: HomeStatus = { kind: "IN_REVIEW", since: "2026-12-21T18:00:00.000Z" };

it("shows exactly one next step: what takes seconds first, then what takes somebody else days", () => {
  expect([
    step({ kind: "NEEDS_DETAILS" }, ["photos", "price"]),
    step({ kind: "NEEDS_PROOF" }, ["photos", "price"]),
    step({ kind: "NEEDS_PROOF" }, ["photos"]),
    step(review, ["photos"]),
    step(review, []),
    step({ kind: "REJECTED", reason: "The ID can't be read." }, ["price"]),
  ]).toEqual(["Add the address", "Add the price", "Verify this home", "Add photos", null, "Fix it"]);
});

it("leads a ready home to its buyers, and somebody who may not see them yet to what is missing", () => {
  const ready: HomeStatus = { kind: "READY", test: false };
  expect(nextStep({ homeId: "h1", missing: ["photos"], search: true, status: ready })).toEqual({ href: "/?home=h1", label: "Find buyers" });
  // Whoever is on hold can't answer either.
  const answer = (yourTurn: number, search = true) => nextStep({ homeId: "h1", missing: [], search, status: ready, yourTurn });
  expect([answer(1), answer(2)?.label, answer(1, false)]).toEqual([{ href: "/negotiations?home=h1", label: "Answer the LOI" }, "Answer 2 LOIs", null]);
  expect(step(ready, ["photos"], false)).toBe("Add photos");
  expect(step(ready, [], false)).toBeNull();
  expect(step({ deletable: false, kind: "ARCHIVED", sold: false }, ["price"])).toBeNull();
});

it("answers a buyer who waits before it looks for more of them", () => {
  const [tess, amy] = [{ href: "/messages/1", name: "Tess", tour: false }, { href: "/messages/2", name: "Amy", tour: true }];
  const next = (asks: Asking[], more: object = {}) => nextStep({ asks, homeId: "h1", missing: [], search: true, status: { kind: "READY", test: false }, ...more });
  expect(next([tess])).toEqual({ href: "/messages/1", label: "Answer Tess" });
  expect(next([amy])).toEqual({ href: "/messages/2", label: "Pick a tour time" });
  expect(next([tess, amy])).toEqual({ href: "/seller/invites?home=h1", label: "Answer 2 buyers" });
  expect([next([tess], { yourTurn: 1 })?.label, next([tess], { search: false })]).toEqual(["Answer the LOI", null]);
});

it("goes on with whoever the seller has agreed with, not with more buyers", () => {
  const [maya, amy] = [{ href: "/negotiations/1", name: "Maya", state: "aligned" }, { href: "/negotiations/2", name: "Amy", state: "aligned" }] as [Agreement, Agreement];
  const next = (agreed: Agreement[], yourTurn = 0) => nextStep({ agreed, homeId: "h1", missing: [], search: true, status: { kind: "READY", test: false }, yourTurn });
  expect([agreedText([]), agreedText([maya]), agreedText([maya, amy])]).toEqual([null, "Terms aligned with Maya", "Terms aligned with Maya and Amy"]);
  expect(next([maya])).toEqual({ href: "/negotiations/1", label: "See what's next" });
  expect(next([maya, amy])).toEqual({ href: "/negotiations?home=h1", label: "See what's next" });
  expect(next([maya], 1)?.label).toBe("Answer the LOI");
  expect([agreedText([maya, { ...amy, state: "contract" }]), next([maya, { ...amy, state: "contract" }])?.href]).toEqual(["Under contract with Amy", "/negotiations/2"]);
  // Nobody with a contract is sent to another buyer's letter first.
  expect(next([{ ...maya, state: "contract" }], 1)?.label).toBe("See what's next");
  expect([agreedText([{ ...maya, state: "sold" }]), next([{ ...maya, state: "sold" }])?.label]).toEqual(["Maya says the sale has closed", "Confirm the sale"]);
  expect(statusText({ deletable: false, kind: "ARCHIVED", sold: true }).text).toBe("Sold");
});

it("says since when a home is being checked", () => {
  expect(statusText({ kind: "IN_REVIEW", since: new Date().toISOString() })).toEqual({ text: "In review since today", tone: "wait" });
  expect(statusText({ kind: "IN_REVIEW", since: "2026-01-05T18:00:00.000Z" }).text).toMatch(/^In review since \S+/);
});
