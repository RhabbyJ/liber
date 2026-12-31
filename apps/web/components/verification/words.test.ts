import { describe, expect, it } from "vitest";
import { plainSpaces } from "../../lib/format";
import type { Paper, Standing } from "../../server/buyer/verification";
import { verificationNews } from "./words";

const paper = (state: Paper["state"]): Paper => ({ id: "paper", name: "letter.pdf", reason: null, sentAt: "2026-12-20T18:00:00.000Z", state });
const nothing = { state: "NONE", type: "VERIFIED_FUNDS" } as const satisfies Standing;
const verified = (more: Partial<Extract<Standing, { state: "VERIFIED" }>> = {}): Standing =>
  ({ covers: null, document: { id: "old", name: null }, isTest: false, next: null, soon: false, state: "VERIFIED", type: "PRE_APPROVED", until: "2027-01-03T20:00:00.000Z", wants: null, ...more });
const ended = (type: Standing["type"]): Standing => ({ at: "2026-12-01T18:00:00.000Z", reason: null, state: "ENDED", type });

describe("what the profile says about verification", () => {
  it.each<[string, Standing[], string]>([
    ["invites somebody who has nothing", [nothing], "Get verified"],
    ["does not take a test for a verification", [verified({ isTest: true })], "Get verified"],
    ["is quiet once a badge is there", [verified(), nothing, ended("VERIFIED_IDENTITY")], "Verification"],
    ["asks for the money when only the ID is checked", [verified({ type: "VERIFIED_IDENTITY" }), nothing], "Show how you'll pay"],
    ["is not quiet about how somebody pays", [ended("PRE_APPROVED"), nothing, verified({ type: "VERIFIED_IDENTITY" })], "Your pre-approval letter no longer counts"],
    ["says that a document is being looked at", [nothing, { ...paper("REVIEW"), type: "PRE_APPROVED" }], "Your pre-approval letter is in review"],
    ["warns before a badge ends", [verified({ soon: true }), { ...paper("REVIEW"), type: "VERIFIED_FUNDS" }], "Your pre-approval letter counts until Jan 3, 2027"],
    ["does not warn when the new document is already there", [verified({ next: paper("REVIEW"), soon: true })], "Your pre-approval letter is in review"],
    ["puts a refusal first", [verified({ soon: true }), { ...paper("REJECTED"), type: "VERIFIED_IDENTITY" }], "Your photo ID wasn't approved"],
    ["tells of a refused renewal too", [verified({ next: paper("REJECTED") })], "Your pre-approval letter wasn't approved"],
    ["does not let a refused renewal hide a badge that ends soon", [verified({ next: paper("REJECTED"), type: "VERIFIED_IDENTITY" }), verified({ soon: true })], "Your pre-approval letter counts until Jan 3, 2027"],
    ["says when the budget is higher than the paper", [verified({ covers: 800_000, soon: true, wants: 850_000 }), nothing], "Your pre-approval letter covers homes up to $800,000"],
    ["waits for the paper that covers more", [verified({ covers: 800_000, next: paper("REVIEW"), wants: 850_000 })], "Your pre-approval letter is in review"],
    ["reminds of a badge that has ended when there is no other", [nothing, ended("VERIFIED_IDENTITY")], "Your photo ID no longer counts"],
  ])("%s", (_, standings, title) => expect(plainSpaces(verificationNews(standings).title)).toBe(title));

  it("leads to the row it speaks of", () => {
    expect(verificationNews([nothing, { ...paper("REVIEW"), type: "VERIFIED_IDENTITY" }]).href).toBe("/buyer/badges#photo-id");
  });
});
