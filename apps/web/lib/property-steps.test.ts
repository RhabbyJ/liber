import { expect, it } from "vitest";
import type { HomeStatus } from "../server/homes/status";
import { nextStep, statusText, type MissingPart } from "./property-steps";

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
  ]).toEqual(["Add the address", "Add the price", "Confirm you own it", "Add photos", null, "Fix it"]);
});

it("leads a ready home to its buyers, and somebody who may not see them yet to what is missing", () => {
  const ready: HomeStatus = { kind: "READY", test: false };
  expect(nextStep({ homeId: "h1", missing: ["photos"], search: true, status: ready })).toEqual({ href: "/?home=h1", label: "Find buyers" });
  // Whoever is on hold can't answer either.
  const answer = (yourTurn: number, search = true) => nextStep({ homeId: "h1", missing: [], search, status: ready, yourTurn });
  expect([answer(1), answer(2)?.label, answer(1, false)]).toEqual([{ href: "/negotiations?home=h1", label: "Answer the LOI" }, "Answer 2 LOIs", null]);
  expect(step(ready, ["photos"], false)).toBe("Add photos");
  expect(step(ready, [], false)).toBeNull();
  expect(step({ deletable: false, kind: "ARCHIVED" }, ["price"])).toBeNull();
});

it("says since when a home is being checked", () => {
  expect(statusText({ kind: "IN_REVIEW", since: new Date().toISOString() })).toEqual({ text: "In review since today", tone: "wait" });
  expect(statusText({ kind: "IN_REVIEW", since: "2026-01-05T18:00:00.000Z" }).text).toMatch(/^In review since \S+/);
});
