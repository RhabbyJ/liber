import { existsSync } from "node:fs";
import path from "node:path";
import { HOME_TYPES } from "@liber/validators";
import { expect, it } from "vitest";
import { propertyPhotoSrc } from "./property-photos";

it("has several samples for every kind of home, and keeps to one for the same home", () => {
  for (const { value: type } of HOME_TYPES) {
    const sources = new Set(Array.from({ length: 60 }, (_, index) => propertyPhotoSrc(type, `home-${index}`)));
    expect(sources.size, type).toBeGreaterThan(1);
    for (const source of sources) expect(existsSync(path.resolve("public", source.slice(1))), source).toBe(true);
    expect(propertyPhotoSrc(type, "home-1")).toBe(propertyPhotoSrc(type, "home-1"));
  }
});
