import { afterEach, expect, it, vi } from "vitest";
import { openPicture } from "./draw-picture";

afterEach(() => vi.unstubAllGlobals());

it("opens a picture also where the browser does not know every option, and says no to what is none", async () => {
  const picture = { close: () => undefined };
  vi.stubGlobal("createImageBitmap", async (_file: Blob, options?: object) => { if (options) throw new TypeError("Unknown option"); return picture; });
  expect(await openPicture(new Blob(["x"]))).toBe(picture);
  vi.stubGlobal("createImageBitmap", async () => { throw new Error("no picture"); });
  expect(await openPicture(new Blob(["x"]))).toBeNull();
});
