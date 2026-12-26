import { startUploadSchema } from "@liber/validators";
import { expect, it, vi } from "vitest";
import { photoId } from "./property-photo-file";
import { missing } from "./property-photo-list";

const HOME = { homeId: "h1", version: 1 };
const file = (text: string) => new File([text], "IMG_1.jpg", { type: "image/jpeg" });

it("knows a photo again, for the same home at the same address", async () => {
  const id = await photoId(file("a"), HOME);
  expect(await photoId(new Blob(["a"]), HOME)).toBe(id);
  const others = await Promise.all([photoId(file("b"), HOME), photoId(file("a"), { ...HOME, homeId: "h2" }), photoId(file("a"), { ...HOME, version: 2 }), photoId(file("aa"), HOME)]);
  expect(new Set([id, ...others]).size).toBe(5);
  for (const one of [id, ...others]) {
    expect(startUploadSchema.safeParse({ id: one, name: "a.jpg", purpose: { ...HOME, kind: "PHOTO" }, size: 9, type: "image/jpeg" }).success).toBe(true);
  }
  // Much larger than what is looked at, and different only in size.
  const long = "x".repeat(70_000);
  expect(await photoId(file(long), HOME)).not.toBe(await photoId(file(`${long}x`), HOME));
  vi.stubGlobal("crypto", { randomUUID: () => "by chance" });
  expect(await photoId(file("a"), HOME)).toBe("by chance");
  vi.unstubAllGlobals();
});

it("sends only what is missing when all of them are chosen again, and counts the room after that", () => {
  const chosen = Array.from({ length: 40 }, (_, index) => ({ id: `p${index}` }));
  const there = chosen.slice(0, 25).map(({ id }) => id);
  expect(missing(chosen, { room: 25, there })).toEqual({ fresh: chosen.slice(25), here: 25, tooMany: 0 });
  expect(missing([...chosen, chosen[39]!], { room: 10, there })).toEqual({ fresh: chosen.slice(25, 35), here: 26, tooMany: 5 });
  expect(missing(chosen, { room: -1, there: [] })).toEqual({ fresh: [], here: 0, tooMany: 40 });
});
