import { describe, expect, it } from "vitest";
import { layOut, sizeOf, type Name } from "./map-names";
import { pinsAt, shortCount, type Pin } from "./map-pins";
import { project, type LngLat } from "./map-projection";

const pin = (name: string, at: LngLat, count: number, more: Partial<Pin> = {}): Pin => ({ areas: [name.toLowerCase().replaceAll(" ", "-")], at, count, from: 0, into: 0, more: [], names: [name], around: [], ...more });
/** Seven pixels a letter, as in the map's type. */
const widthOf = (name: string) => name.length * 7;
const lay = (pins: Pin[], zoom: number, home: Parameters<typeof layOut>[0]["home"] = null) => {
  const { isBelow, names } = layOut({ home, pins, shown: pinsAt(pins, zoom), widthOf, zoom });
  return { isBelow, names: Object.fromEntries([...names.values()].map(({ lines, side }) => [lines.join("|"), side])), texts: [...names.values()].map(({ lines }) => lines.join("|")) };
};
/** A place so many pixels to the right of and below Pasadena at zoom 10. */
const PASADENA: LngLat = [-118.139, 34.16];
const beside = (right: number, down: number): LngLat => {
  const degrees = 360 / (512 * 2 ** 10);
  return [PASADENA[0] + right * degrees, PASADENA[1] - down * degrees * Math.cos((34.16 * Math.PI) / 180)];
};

describe("the names beside the numbers", () => {
  it("say what a number stands for, without ZIP codes and without the county", () => {
    const pins = [
      pin("Pasadena", PASADENA, 9, { areas: ["pasadena", "91101"], more: [[11, 12, 5]], names: ["Pasadena", "91101"] }),
      pin("Altadena", beside(0, -20), 3, { from: 11, into: 0 }), pin("91001", beside(4, -20), 2, { from: 11, into: 0 }), pin("Sierra Madre", beside(20, 0), 2, { from: 11, into: 0 }),
      pin("Los Angeles", beside(-300, 200), 40, { areas: ["los-angeles", "los-angeles-county"], names: ["Los Angeles", "Los Angeles County"] }),
      pin("90021", beside(-300, 400), 1),
    ];
    expect(lay(pins, 10).texts).toEqual(["Los Angeles", "Pasadena +2", "90021"]);
    expect(lay(pins, 11).texts).toEqual(["Los Angeles", "Pasadena", "Altadena", "91001", "Sierra Madre", "90021"]);
  });

  it("call a number for many places after the region most of them lie in, unless most of its buyers want the first place", () => {
    const near = Array.from({ length: 6 }, (_, index) => pin(`Place ${index}`, beside(index * 4, 0), 2, { from: 11, into: 0, around: [index < 4 ? "Westside LA" : "Central LA", "Los Angeles"] }));
    const group = (own: number, more: Partial<Pin> = {}) => [pin("Mar Vista", PASADENA, own, { more: [[11, 20, 7]], around: ["Westside LA", "Los Angeles"], ...more }), ...near];
    const far = (name: string) => pin(name, beside(900, 0), 30);
    expect(lay(group(6), 10).texts).toEqual(["Westside LA"]);
    expect(lay(group(6), 11).texts[0]).toBe("Mar Vista");
    expect(lay(group(12), 10).texts).toEqual(["Mar Vista +6"]);
    expect(lay([...group(6), far("Westside LA")], 10).texts).toEqual(["Westside LA", "Los Angeles"]);
    expect(lay([...group(6), far("Westside LA"), far("Los Angeles")], 10).texts).toContain("Mar Vista +6");
    // Four of nine are too few for the region, but not for the city. And four more places are not many.
    const others = [7, 8].map((index) => pin(`Place ${index}`, beside(0, index), 1, { from: 11, into: 0 }));
    expect(lay([...group(6, { around: ["Los Angeles"] }), ...others], 10).texts).toEqual(["Los Angeles"]);
    expect(lay([...group(6, { around: [] }), ...others, ...others, ...others], 10).texts).toEqual(["Mar Vista +12"]);
    expect(lay(group(6).slice(0, 5), 10).texts).toEqual(["Mar Vista +4"]);
  });

  it("count ZIP codes where a number stands for nothing else", () => {
    const pins = [pin("Echo Park 90026", PASADENA, 5, { more: [[11, 8, 3]] }), pin("Highland Park 90042", beside(30, 0), 2, { from: 11 }), pin("90031", beside(0, 30), 2, { from: 11 })];
    expect(lay(pins, 10).texts).toEqual(["Echo Park|90026 +2"]);
    expect(lay(pins, 11).texts).toEqual(["Echo Park 90026", "Highland Park|90042", "90031"]);
  });

  it("go on two lines when they are long", () => {
    const names = ["Unincorporated Angeles National Forest", "San Francisquito Canyon/Bouquet Canyon", "Palos Verdes Estates", "Hermosa Beach", "Atwater Village 90039", "La Cañada Flintridge 91011"];
    const pins = names.map((name, index) => pin(name, beside(0, index * 200), 9 - index, index === 2 ? { more: [[12, 7, 2]] } : {}));
    expect(lay([...pins, pin("Lomita", beside(0, 420), 1, { from: 12, into: 2 })], 10).texts)
      .toEqual(["Unincorporated Angeles|National Forest", "San Francisquito Canyon/|Bouquet Canyon", "Palos Verdes|Estates +1", "Hermosa Beach", "Atwater Village|90039", "La Cañada|Flintridge 91011"]);
  });

  it("stand under their number, elsewhere beside it when the next number is there, and nowhere without room", () => {
    const [burbank, glendale] = [pin("Burbank", beside(-48, 0), 10), pin("Glendale", PASADENA, 12)];
    expect(lay([burbank, glendale], 10).names).toEqual({ Burbank: "above", Glendale: "below" }); // the one more buyers want chooses first
    expect(lay([burbank, glendale], 11).names).toEqual({ Burbank: "below", Glendale: "below" });
    expect(lay([glendale, pin("Eagle Rock", beside(8, 40), 5)], 10).names).toEqual({ "Eagle Rock": "below", Glendale: "above" });
    const around = [beside(0, -44), beside(0, 44), beside(-44, 0), beside(44, 0)].map((at, index) => pin(`Number ${index}`, at, 40));
    expect(lay([glendale, ...around], 10).names).toMatchObject({ Glendale: null });
  });

  it("lie on nothing else, at every zoom and also between two looks", () => {
    let seed = 7;
    const next = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    const pins = Array.from({ length: 60 }, (_, index) => pin(`Place ${"x".repeat(index % 9)}${index % 5 ? "" : " and one more"} ${index}`, beside(next() * 700 - 350, next() * 700 - 350), Math.ceil(next() ** 4 * 200)));
    for (const zoom of [9, 9.75, 10, 10.25, 10.5, 11, 13]) {
      const shown = pinsAt(pins, zoom);
      const { names } = layOut({ home: null, pins, shown, widthOf, zoom });
      const sides = [...names.values()].map(({ side }) => side);
      expect(sides.filter(Boolean).length).toBeGreaterThan(8);
      if (zoom === 10) expect(new Set(sides)).toEqual(new Set(["above", "below", "left", "right", null]));
      for (const closer of [zoom, zoom + 0.12, zoom + 0.249]) {
        const middle = (at: LngLat) => project({ center: PASADENA, zoom: closer }, { height: 0, width: 0 }, at);
        const boxes = shown.flatMap((one) => {
          const [[x, y], half] = [middle(one.at), sizeOf(one.count) / 2];
          const circle = { bottom: y + half, index: one.index, left: x - half, right: x + half, top: y - half };
          const label = drawn(names.get(one.index)!, x, y, half);
          return label ? [{ ...circle, isName: false }, { ...label, index: one.index, isName: true }] : [{ ...circle, isName: false }];
        });
        const meets = boxes.filter(({ isName }) => isName).flatMap((label) => boxes.filter((other) =>
          other.index !== label.index && label.left < other.right && other.left < label.right && label.top < other.bottom && other.top < label.bottom));
        expect(meets).toEqual([]);
      }
    }
  });

  it("take as long as there are names, not as there are pairs of them", () => {
    const groups = Array.from({ length: 12 }, (_, group) => Array.from({ length: 50 }, (_, index) => pin(`Place ${index}`, beside(group * 600 + (index % 10) * 55, Math.floor(index / 10) * 55), 5)));
    const time = (lots: Pin[][]) => { const from = performance.now(); for (const pins of lots) lay(pins, 10); return performance.now() - from; };
    // Each in turn, and the best of them: what else the computer does meanwhile slows down both.
    const rounds = Array.from({ length: 12 }, () => [time([groups.flat()]), time(groups)] as const);
    const [together, apart] = [0, 1].map((side) => Math.min(...rounds.map((round) => round[side]!)));
    expect(together! / apart!).toBeLessThan(6);
  });

  it("make room for the label of a home, which goes where it hides fewer numbers", () => {
    const alone = { at: PASADENA, width: 120 };
    expect(lay([pin("Glendale", beside(0, -30), 8)], 10, alone)).toMatchObject({ isBelow: true });
    expect(lay([pin("Glendale", beside(0, 30), 8)], 10, alone)).toMatchObject({ isBelow: false, names: { Glendale: "below" } });
    // Under this number lies the label above the home.
    expect(lay([pin("Glendale", beside(0, -56), 8), pin("Tujunga", beside(30, 30), 4)], 10, alone)).toMatchObject({ isBelow: false, names: { Glendale: "above" } });
  });

  it("need no pins", () => {
    expect(lay([], 10)).toEqual({ isBelow: false, names: {}, texts: [] });
  });
});

/** Where the styles put a name: its text without the air around it. */
function drawn({ lines, side }: Name, x: number, y: number, half: number) {
  const [width, height] = [Math.max(...lines.map(widthOf)), lines.length * 16];
  if (!side) return null;
  const [left, top] = { above: [x - width / 2, y - half - 1 - height], below: [x - width / 2, y + half + 1], left: [x - half - 5 - width, y - height / 2], right: [x + half + 5, y - height / 2] }[side] as [number, number];
  return { bottom: top + height, left, right: left + width, top };
}

describe("a number", () => {
  it("is never wider than its pin", () => {
    expect([7, 940, 1_000, 1_249, 9_949, 9_950, 12_400].map(shortCount)).toEqual(["7", "940", "1K", "1.2K", "9.9K", "10K", "12K"]);
  });
});
