import { describe, expect, it } from "vitest";
import { held, LARGE, scaled, WHOLE } from "./enlarge";

const frame = { height: 600, width: 1000 };
const picture = { height: 600, width: 900 };

describe("a photo made larger", () => {
  it("keeps what is under the finger where it is", () => {
    const view = scaled(WHOLE, LARGE, [200, -100]);
    expect(view).toEqual({ scale: 2.5, x: -300, y: 150 });
    // The same spot of the picture, before and after.
    expect([(200 - view.x) / view.scale, (-100 - view.y) / view.scale]).toEqual([200, -100]);
    expect(scaled(view, 1 / LARGE, [200, -100])).toEqual(WHOLE);
  });

  it("gets no smaller than its frame and no larger than one can use", () => {
    expect(scaled(WHOLE, 0.2, [50, 50])).toEqual(WHOLE);
    expect(scaled(scaled(WHOLE, 3, [0, 0]), 3, [0, 0]).scale).toBe(4);
  });

  it("cannot be pushed out of its frame", () => {
    expect(held({ scale: 2, x: 5_000, y: -5_000 }, frame, picture)).toEqual({ scale: 2, x: 400, y: -300 });
    // At first it is narrower than the frame: it stays in the middle.
    expect(held({ scale: 1.05, x: 80, y: 0 }, frame, picture)).toMatchObject({ x: 0 });
    expect(held({ scale: 1, x: 30, y: 30 }, frame, picture)).toEqual(WHOLE);
  });
});
