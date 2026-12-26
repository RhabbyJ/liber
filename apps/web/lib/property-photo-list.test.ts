import { expect, it } from "vitest";
import type { SavedPhoto } from "./direct-upload";
import { changed, isTiny, type PhotoChange } from "./property-photo-list";

const photo = (id: string, order: number) => ({ caption: null, id, order }) as SavedPhoto;
const list = ["a", "b", "c", "d"].map(photo);
const after = (...changes: PhotoChange[]) => changes.reduce(changed, list).map(({ caption, id }) => (caption ? `${id}: ${caption}` : id));

it("shows several changes to the photos one on top of the other", () => {
  expect(after({ order: ["c", "a", "b"] })).toEqual(["c", "a", "b", "d"]);
  expect(after({ gone: ["b"] }, { caption: "Garden", id: "c" })).toEqual(["a", "c: Garden", "d"]);
  // Deleted ones come back to their places, and nothing else moves back with them.
  expect(after({ gone: ["b", "d"] }, { back: [list[3]!, list[1]!] })).toEqual(["a", "b", "c", "d"]);
  expect(after({ gone: ["d"] }, { order: ["c", "a", "b"] }, { back: [list[3]!] })).toEqual(["c", "a", "b", "d"]);
});

it("tells a photo that is too small for any screen", () => {
  expect([[60, 40], [639, 300], [400, 640], [null, null]].map(([width, height]) => isTiny({ height: height!, width: width! }))).toEqual([true, true, false, false]);
});
