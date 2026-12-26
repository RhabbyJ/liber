import { expect, it } from "vitest";
import { plainSpaces } from "./format";
import { agreedTo, endingLines, endsNothing, type Ending } from "./property-ending";

const nothing: Ending = { chats: 0, invites: 0, letters: [], photos: 0, proof: false, tours: [], which: false };
const lines = (ending: Partial<Ending>, other?: boolean) => endingLines({ ...nothing, ...ending }, other).map(plainSpaces);
const at = "2026-12-28T19:00:00.000Z";

it("says what ends in short sentences", () => {
  expect(lines({ invites: 1 })).toEqual(["1 open invite ends. The buyer is told."]);
  expect(lines({ chats: 2, invites: 1, photos: 3, proof: true })).toEqual(["2 chats and 1 open invite end. The buyers are told.", "Your ownership is checked again, with a bill for the new address."]);
  expect(lines({ chats: 2, invites: 1, photos: 3, proof: true }, true)).toEqual([
    "2 chats and 1 open invite end. The buyers are told.", "Your ownership is checked again, with a bill for the new address.", "Its 3 photos are no longer shown.",
  ]);
  expect(lines({ photos: 1, which: true }, true)).toEqual(["Its photo is no longer shown."]);
});

it("names what two people have agreed on, and an LOI that waits", () => {
  expect(lines({ chats: 1, letters: [{ name: "Amy", state: "aligned" }] })).toEqual(["1 chat ends, and with it the terms you and Amy agreed on. The buyer is told."]);
  expect(lines({ chats: 2, letters: [{ name: "Amy", state: "mine" }] })).toEqual(["2 chats end, and with them the LOI from Amy that waits for your answer. The buyers are told."]);
  expect(lines({ chats: 3, letters: [{ name: "Amy", state: "aligned" }, { name: "Ella", state: "theirs" }], tours: [{ at, name: "Ben" }] })).toEqual([
    "3 chats end. The buyers are told.", "The terms you and Amy agreed on end.", "The LOI that waits for Ella's answer ends.", "The tour with Ben on Mon, Dec 28 at 11:00 AM PT is cancelled.",
  ]);
});

it("asks only when something is lost, and a yes counts for exactly that", () => {
  expect(endsNothing(nothing)).toBe(true);
  // A photo that goes along is not lost.
  expect(endsNothing({ ...nothing, photos: 3 })).toBe(true);
  for (const lost of [{ chats: 1 }, { invites: 1 }, { proof: true }, { which: true }]) expect(endsNothing({ ...nothing, ...lost })).toBe(false);
  const letter = (state: "aligned" | "mine") => agreedTo({ ...nothing, chats: 1, letters: [{ name: "Amy", state }] });
  expect(letter("mine")).not.toBe(letter("aligned"));
});
