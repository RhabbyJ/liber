import { describe, expect, it } from "vitest";
import { COUNTY_BOX } from "./map-county";
import { furtherGoal, goalOf } from "./map-goal";
import type { Pin } from "./map-pins";
import { fit, fitClear, project, type LngLat, type Rect } from "./map-projection";

const pin = (slug: string, at: LngLat, more: Partial<Pin> = {}): Pin => ({ areas: [slug], at, count: 5, from: 0, into: 0, more: [], names: [slug], around: [], ...more });
const STUDIO_CITY: LngLat = [-118.396, 34.139];
const pins = [
  pin("san-fernando-valley", [-118.5, 34.22]), pin("studio-city", [-118.39, 34.14], { from: 10, into: 0 }), pin("pasadena", [-118.139, 34.16]),
  pin("los-angeles", [-118.25, 34.05], { areas: ["los-angeles", "los-angeles-county"] }),
];
const nothing = { area: null, home: null, homeIn: null, pins, query: { area: null, map: null }, unknown: false };
const home = { at: STUDIO_CITY, id: "home" };

describe("what the map shows first", () => {
  it("is the home and everybody who fits it", () => {
    const goal = goalOf({ ...nothing, home, homeIn: ["studio-city", "san-fernando-valley", "los-angeles-county"] })!;
    expect([goal.key, goal.box]).toEqual(["home", [-118.5, 34.139, -118.39, 34.22]]);
    // Closer in Studio City has a number of its own, further out it belongs to the valley's.
    expect([9, 11].map((zoom) => goal.numbers!(zoom).length)).toEqual([1, 2]);
  });

  it("goes as far as those who want all of the county only when nobody else fits", () => {
    const box = (...homeIn: string[]) => goalOf({ ...nothing, home, homeIn })!.box;
    expect(box("91604", "los-angeles-county")).toEqual([-118.396, 34.05, -118.25, 34.139]);
    expect(box("studio-city", "los-angeles-county")).toEqual([-118.396, 34.139, -118.39, 34.14]);
    expect(box("91604")).toEqual([...STUDIO_CITY, ...STUDIO_CITY]);
  });

  it("waits for the answer about a home, and shows the home alone when none comes", () => {
    expect(goalOf({ ...nothing, home, homeIn: null })).toBeNull();
    const alone = goalOf({ ...nothing, home, homeIn: undefined })!;
    expect([alone.alone, alone.box, alone.numbers!(12)]).toEqual([true, [...STUDIO_CITY, ...STUDIO_CITY], []]);
    // Also when nobody fits, an answer is an answer.
    for (const homeIn of [["studio-city"], []]) expect(goalOf({ ...nothing, home, homeIn })).toMatchObject({ alone: false, key: alone.key });
  });

  it("is what lies around a home whose address has no place on the map", () => {
    const nowhere = { at: null, id: "no-address" };
    const around = (homeIn: string[] | null | undefined) => goalOf({ ...nothing, home: nowhere, homeIn });
    expect(around(["studio-city", "san-fernando-valley", "los-angeles-county"])).toMatchObject({ box: [-118.5, 34.14, -118.39, 34.22], key: "no-address" });
    expect(around(null)).toBeNull();
    for (const homeIn of [undefined, [], ["los-angeles-county"], ["91604"]]) expect(around(homeIn)!.key).toBe("county");
  });

  it("goes out from a piece of the map until these numbers are in it", () => {
    expect(furtherGoal([-118.3, 34.2, -118.2, 34.3], [[-118.5, 34.22], [-118.25, 34.05]]).box).toEqual([-118.5, 34.05, -118.2, 34.3]);
    expect(furtherGoal([-118.3, 34.2, -118.2, 34.3], []).box).toEqual([-118.3, 34.2, -118.2, 34.3]);
  });

  it("is a chosen place or a piece of the map before the home, and the county for a place that does not exist", () => {
    const box: [number, number, number, number] = [-118.2, 34.12, -118.07, 34.25];
    const place = goalOf({ ...nothing, area: { box, slug: "pasadena" }, home, homeIn: ["studio-city"], query: { area: "pasadena", map: null } })!;
    expect([place.key, place.box, place.numbers!(12)]).toEqual(["pasadena", box, [[-118.139, 34.16]]]);
    expect(goalOf({ ...nothing, query: { area: "pasadena", map: null } })).toBeNull();
    expect(goalOf({ ...nothing, query: { area: "atlantis", map: null }, unknown: true })!.key).toBe("county");
    expect(goalOf({ ...nothing, area: { box, slug: "pasadena" }, query: { area: "pasadena", map: box } })).toEqual({ box, key: box.join(), maxZoom: 17 });
    expect(goalOf({ ...nothing, home, homeIn: [], query: { area: null, map: COUNTY_BOX } })).toMatchObject({ box: COUNTY_BOX, key: COUNTY_BOX.join(), margin: { bottom: 28 } });
  });
});

describe("a place that was chosen", () => {
  /** The map of a phone, of a phone on its side, of a tablet and beside the list, with what lies on it. */
  const chips = (width: number): Rect => ({ bottom: 48, left: width / 2 - 135, right: width / 2 + 135, top: 12 });
  const corner = ({ height, width }: { height: number; width: number }): Rect => ({ bottom: height - 36, left: width - 56, right: width - 12, top: height - 124 });
  const maps = [
    { size: { height: 588, width: 375 }, switcher: true }, { size: { height: 620, width: 390 }, switcher: true }, { size: { height: 315, width: 812 }, switcher: false },
    { size: { height: 840, width: 768 }, switcher: false }, { size: { height: 760, width: 616 }, switcher: false }, { size: { height: 760, width: 1180 }, switcher: false },
  ].map(({ size, switcher }) => ({ over: [chips(size.width), corner(size), ...(switcher ? [{ bottom: size.height - 16, left: size.width / 2 - 47, right: size.width / 2 + 47, top: size.height - 60 }] : [])], size }));
  let seed = 11;
  const next = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;

  it("has none of its numbers under a button, on every size of map", () => {
    let moved = 0;
    for (let round = 0; round < 60; round += 1) {
      const [west, south, width, height] = [-118.7 + next() * 0.4, 33.75 + next() * 0.4, 0.03 + next() * 0.5, 0.03 + next() * 0.4];
      const area = { box: [west, south, west + width, south + height] as [number, number, number, number], slug: "place" };
      const own = Array.from({ length: 1 + Math.floor(next() * 12) }, (_, index) => pin(`p${index}`, [west + next() * width, south + next() * height]));
      const goal = goalOf({ ...nothing, area, pins: own, query: { area: "place", map: null } })!;
      for (const { over, size } of maps) {
        const look = fitClear(goal.box, size, { ...goal, numbers: goal.numbers!, over });
        const [left, top] = project(look, size, [west, south + height]);
        const [right, bottom] = project(look, size, [west + width, south]);
        expect(Math.min(left, top, size.width - right, size.height - bottom)).toBeGreaterThan(20);
        for (const { at } of own) {
          const [x, y] = project(look, size, at);
          expect(over.filter((button) => x > button.left - 22 && x < button.right + 22 && y > button.top - 22 && y < button.bottom + 22)).toEqual([]);
        }
        if (look.zoom < fit(goal.box, size, goal).zoom) moved += 1;
      }
    }
    // Most of them need nothing, or a small move to one side.
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(180);
  });
});
