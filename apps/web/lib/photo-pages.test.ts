import { FILE_RULES } from "@liber/validators";
import { expect, it, vi } from "vitest";
import { fileOf, whatIsMissing, type PhotoPage } from "./photo-pages";

const MB = 1024 * 1024;
const page = (id: string, size: number): PhotoPage => ({ height: 2_600, id, jpeg: new Blob([new Uint8Array(size)]), name: `${id}.jpg`, preview: "", width: 1_950 });

it("sends one photo as it is, and several as one PDF named after what it is", async () => {
  const one = await fileOf([page("front", 100)], "Photo ID");
  expect([one.name, one.type, one.size]).toEqual(["front.jpg", "image/jpeg", 100]);
  const two = await fileOf([page("a", 100), page("b", 100)], "Pre-approval letter");
  expect([two.name, two.type]).toEqual(["Pre-approval letter.pdf", "application/pdf"]);
});

it("makes many pages smaller until the document may be sent", async () => {
  const shrink = vi.fn(async (_: unknown, size: number) => page("less", size === 2_000 ? 1.5 * MB : MB / 2));
  const pages = Array.from({ length: 20 }, (_, index) => page(`p${index}`, 2 * MB));
  const file = await fileOf(pages, "Statement", shrink);
  expect(file.size).toBeLessThan(FILE_RULES.document.maxBytes);
  expect(new Set(shrink.mock.calls.map(([, size]) => size))).toEqual(new Set([2_000, 1_500]));
  shrink.mockClear();
  await fileOf(pages.slice(0, 5), "Statement", shrink);
  expect(shrink).not.toHaveBeenCalled();
});

it("names every photo that did not become a page", () => {
  expect(whatIsMissing([], 0)).toBeNull();
  expect(whatIsMissing(["2.heic"], 0)).toEqual({ message: "This photo can't be opened here. Save it as JPG, or take a new one.", name: "2.heic" });
  expect(whatIsMissing(["2.heic", "4.heic"], 0)).toEqual({ message: "These photos can't be opened here. Save them as JPG, or take new ones.", name: "2.heic and 4.heic" });
  expect(whatIsMissing(["1.heic", "2.heic", "3.heic", "4.heic"], 0)?.name).toBe("4 photos");
  expect(whatIsMissing([], 2)).toEqual({ message: "20 pages are the most. 2 photos were left out.", name: "" });
  expect(whatIsMissing(["2.heic"], 1)?.message).toBe("This photo can't be opened here. Save it as JPG, or take a new one. 20 pages are the most. 1 photo was left out.");
});
