import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import manifest from "./manifest";

it("names pictures that exist and have the size it says", async () => {
  for (const { sizes, src } of manifest().icons!) {
    const file = path.join(import.meta.dirname, "../public", src);
    expect(existsSync(file), src).toBe(true);
    const { height, width } = await sharp(file).metadata();
    expect(`${width}x${height}`).toBe(sizes);
  }
});
