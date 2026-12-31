import { roundBox, type MapBox } from "@liber/validators";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contains, furtherGoal, pieceGoal, WHOLE_COUNTY, type Goal } from "../../lib/map-goal";
import { boxOf, type LngLat, type Size } from "../../lib/map-projection";
import { createMapView, type MapView, type Streets as State } from "./map-view";
import { viewBoxOf } from "./outline";
import { closePage, later, openPage, press, resize, Streets, Thing, touch } from "./streets.test-helper";

vi.mock("./mapbox", async (original) => ({ ...await original<typeof import("./mapbox")>(), loadMapbox: async () => ({ Map: Streets }) }));

const place = (key: string, [lng, lat]: LngLat): Goal => ({ box: [lng - 0.07, lat - 0.06, lng + 0.07, lat + 0.06], key, maxZoom: 13 });
const [PASADENA, BURBANK] = [place("pasadena", [-118.13, 34.18]), place("burbank", [-118.32, 34.19])];
const HOME: Goal = { ...place("home", [-118.396, 34.139]), box: [-118.5, 34.13, -118.39, 34.22] };
const HOME_ALONE: Goal = { ...HOME, alone: true, box: [-118.396, 34.139, -118.396, 34.139] };
const WIDE: Size = { height: 760, width: 616 };
const PHONE: Size = { height: 588, width: 375 };
const HIDDEN: Size = { height: 0, width: 0 };

let page: ReturnType<typeof openPage>;
let view: MapView;
/** What the address says, and every piece of the map it was told. It cannot take one once another page is open. */
let says: Goal;
let told: MapBox[];
let elsewhere: boolean;
let states: State[];

async function open(goal: Goal | null, size = WIDE) {
  page = openPage(size);
  [told, elsewhere, states] = [[], false, []];
  view = createMapView({
    base: page.base as never, onBackground: () => {}, onStreets: (state) => states.push(state), root: page.root as never, streets: page.streets as never,
    onMoved(box) {
      if (elsewhere) return false;
      told.push(box);
      says = pieceGoal(box);
      return true;
    },
  });
  if (goal) go(goal);
  await later(1_000);
}
function go(goal: Goal) {
  says = goal;
  view.show(goal);
}
const streets = () => Streets.last!;
const from = ([lng, lat]: LngLat, right: number, up: number): LngLat => [lng + right, lat + up];

/** How many pixels the map is away from what the address says, once everything has come to rest. */
async function apart() {
  await later(2_000);
  const { height, width } = page.root;
  const [drawing, want] = [states.at(-1) === "ready" ? viewBoxOf(boxOf(streets(), { height, width })) : page.base.viewBox, viewBoxOf(view.boxFor(says))].map((box) => box.split(" ").map(Number));
  return Math.max(...want!.map((side, index) => Math.abs(side - drawing![index]!))) * (width / want![2]!);
}

/** Somebody pushes the street map and lets go of it, and it glides on for almost a second. */
async function push() {
  const { center } = streets();
  streets().press();
  streets().drag(from(center, 0.01, 0));
  streets().letGo(from(center, 0.05, 0.03));
  await later(300);
}

afterEach(() => {
  view.destroy();
  closePage();
  Streets.takes = 100;
});

describe("a map that somebody has pushed", () => {
  it("tells the address where it is once it rests, and does not move on its own then", async () => {
    await open(PASADENA);
    await push();
    expect(told).toEqual([]);
    expect(await apart()).toBeLessThan(4);
    expect(told).toHaveLength(1);
    const at = streets().center;
    go(says);
    await later(1_000);
    expect(streets().center).toEqual(at);
  });

  it("stops and tells it before anything beside the map is pressed", async () => {
    await open(PASADENA);
    await push();
    press(page.list);
    expect([told.length, streets().still]).toEqual([1, true]);
    expect(await apart()).toBeLessThan(4);
    // The end of a drag is a press as well, on the map or, when it ends beside it, on what holds both.
    await push();
    for (const end of [page.streets, page.all]) press(end);
    expect([told.length, streets().still]).toEqual([1, false]);
    view.destroy();
    expect(told).toHaveLength(1);
  });

  it("does so without the street map as well", async () => {
    Streets.takes = null;
    await open(WHOLE_COUNTY);
    expect(states.at(-1)).toBe("failed");
    touch(page.root, page.base, "wheel", { deltaMode: 0, deltaY: -300 });
    expect(told).toEqual([]);
    press(page.list);
    expect(told).toHaveLength(1);
    expect(await apart()).toBeLessThan(4);
  });

  it("goes back to what the address says when that cannot change any more", async () => {
    await open(PASADENA);
    await push();
    elsewhere = true;
    expect(await apart()).toBeLessThan(1);
    expect([says, told]).toEqual([PASADENA, []]);
  });

  it("comes back when that was too far away, so a later visit shows the same as the address says", async () => {
    await open(PASADENA);
    streets().press();
    streets().drag(from(streets().center, -0.01, 0));
    streets().letGo([-121, 34.2]);
    expect(await apart()).toBeLessThan(4);
    expect([told.length, streets().center[0]]).toEqual([1, expect.closeTo(-119.4)]);
  });

  it("forgets the push when the address leads elsewhere meanwhile", async () => {
    await open(PASADENA);
    await push();
    go(BURBANK);
    expect(await apart()).toBeLessThan(1);
    await push();
    window.dispatchEvent(new Event("popstate"));
    go(WHOLE_COUNTY);
    expect(await apart()).toBeLessThan(1);
    // Back to where it was before the push: the address has never changed.
    await push();
    window.dispatchEvent(new Event("popstate"));
    go(WHOLE_COUNTY);
    expect(await apart()).toBeLessThan(1);
    expect(told).toEqual([]);
  });

  it("shows the same piece in another size, also when a finger still holds it", async () => {
    await open(PASADENA, PHONE);
    await push();
    const seen = boxOf(streets(), PHONE);
    resize(page.root, { height: 315, width: 812 });
    expect(told).toEqual([roundBox(seen)]);
    expect(await apart()).toBeLessThan(4);
    streets().press();
    streets().drag(from(streets().center, -0.1, 0));
    resize(page.root, PHONE);
    expect(told).toHaveLength(2);
    expect(await apart()).toBeLessThan(4);
  });
});

it("cannot be turned: our numbers are worked out with north at the top", async () => {
  await open(PASADENA);
  expect(streets().turnedBy).toEqual([]);
});

it("goes on with our own drawing when the street map fails, however late, and can try again", async () => {
  Streets.takes = null;
  await open(PASADENA);
  Streets.takes = 100;
  vi.spyOn(Streets.prototype, "getCanvasContainer").mockImplementationOnce(() => { throw new Error("It is gone again."); });
  view.retry();
  await later(1_000);
  expect(states).toEqual(["loading", "failed", "loading", "failed"]);
  go(BURBANK);
  expect(await apart()).toBeLessThan(1);
  view.retry();
  expect(await apart()).toBeLessThan(1);
  expect(states.at(-1)).toBe("ready");
});

describe("a map that nobody sees", () => {
  it("comes back with the place that was chosen in the list while the street map was loading", async () => {
    Streets.takes = 3_000;
    await open(WHOLE_COUNTY, PHONE);
    resize(page.root, HIDDEN);
    go(PASADENA);
    await later(4_000);
    resize(page.root, PHONE);
    expect(await apart()).toBeLessThan(1);
    expect(states).toEqual(["loading", "ready"]);
  });

  it("does not finish a flight that has another goal by now", async () => {
    await open(WHOLE_COUNTY, PHONE);
    go(PASADENA);
    await later(200);
    resize(page.root, HIDDEN);
    go(WHOLE_COUNTY);
    await later(2_000);
    resize(page.root, PHONE);
    expect(await apart()).toBeLessThan(1);
  });

  it("comes back as it was, although a filter has changed the numbers", async () => {
    await open(BURBANK, PHONE);
    page.root.append(Object.assign(new Thing(200, 200, PHONE.width - 200, PHONE.height - 200), { dataset: { over: "" } }));
    const { center } = streets();
    resize(page.root, HIDDEN);
    go({ ...BURBANK, numbers: () => [from([BURBANK.box[2], BURBANK.box[1]], -0.02, 0.02)] });
    resize(page.root, PHONE);
    await later(1_000);
    expect(streets().center).toEqual(center);
    // In another size it has to be fitted anew, and then no number lies under a button.
    resize(page.root, { height: 560, width: PHONE.width });
    expect(await apart()).toBeLessThan(1);
    expect(streets().center).not.toEqual(center);
  });

  it("loads the streets as soon as it is known what they have to show", async () => {
    await open(null);
    expect(states).toEqual([]);
    go(PASADENA);
    expect(await apart()).toBeLessThan(1);
    expect(states).toEqual(["loading", "ready"]);
  });
});

describe("a map on its way to a place", () => {
  /** The number of the place, where a sheet over the lower half of a phone would hide it. */
  const pin = from([-118.13, 34.18], 0, -0.04);
  const sheet = () => new Thing(PHONE.width, 340);

  it("gets there, although a press stops the street map and a panel needs room", async () => {
    await open(WHOLE_COUNTY, PHONE);
    go(PASADENA);
    await later(200);
    streets().press();
    await later(500);
    expect(streets().still).toBe(true);
    streets().letGo();
    press(page.streets, "mouseup");
    expect(await apart()).toBeLessThan(1);

    go(BURBANK);
    await later(200);
    go(PASADENA);
    await later(100);
    press(page.list, "mouseup");
    await later(400);
    expect(streets().still).toBe(false); // nobody hurries it
    go(BURBANK);
    await later(200);
    const away = view.track(sheet() as never, from([-118.32, 34.19], 0, -0.04), true);
    await later(1_000);
    expect(streets().center[1]).toBeLessThan(34.18);
    away();
    expect(await apart()).toBeLessThan(1);
  });

  it("belongs there already, for whoever asks which piece it shows", async () => {
    await open(WHOLE_COUNTY, PHONE);
    go(PASADENA);
    expect(view.box()).toEqual(view.boxFor(PASADENA));
    await later(200);
    says = pieceGoal(view.piece()!);
    go(says);
    expect(await apart()).toBeLessThan(4);
    // The room a panel needs changes nothing about it.
    const [box, piece] = [view.box(), view.piece()];
    view.track(sheet() as never, pin, true);
    await later(1_000);
    expect(streets().center[1]).toBeLessThan(34.17);
    expect([view.box(), view.piece()]).toEqual([box, piece]);
  });

  it("adds up quick presses on the buttons, and tells at once where they lead", async () => {
    await open(WHOLE_COUNTY);
    const { zoom } = streets();
    for (let step = 0; step < 3; step += 1) {
      view.zoomBy(1);
      expect(told).toHaveLength(step + 1);
      await later(50);
    }
    expect(await apart()).toBeLessThan(4);
    expect(streets().zoom).toBeCloseTo(zoom + 3, 1);
  });

  it("goes out as far as a button of ours says, and tells that at once, too", async () => {
    await open(PASADENA);
    view.goTo(furtherGoal(view.box()!, [[-118.5, 34.22]]));
    expect(told).toHaveLength(1);
    expect(await apart()).toBeLessThan(4);
    expect([[-118.5, 34.22], [-118.13, 34.18]].every((at) => contains(told[0]!, at as LngLat))).toBe(true);
  });
});

describe("the map around a home", () => {
  it("stays when the server does not answer this time, and shows who fits once it does", async () => {
    await open(HOME_ALONE);
    expect(await apart()).toBeLessThan(1);
    go(HOME);
    expect(await apart()).toBeLessThan(1);
    const at = streets().center;
    for (const next of [HOME_ALONE, { ...HOME, box: BURBANK.box }]) {
      view.show(next);
      await later(1_000);
      expect(streets().center).toEqual(at);
    }
  });

  it("does not take it out of a hand when the answer comes", async () => {
    await open(HOME_ALONE, PHONE);
    const sheet = new Thing(PHONE.width, 100);
    view.track(sheet as never, HOME_ALONE.box.slice(0, 2) as LngLat, true);
    await later(500);
    streets().press();
    streets().drag(from(streets().center, 0.05, 0));
    go(HOME);
    resize(sheet, { height: 400, width: PHONE.width });
    const to = from(streets().center, 0.05, 0);
    streets().drag(to);
    expect(streets().center).toEqual(to);
    streets().letGo(from(to, 0.01, 0));
    expect(await apart()).toBeLessThan(4);
    expect(told).toHaveLength(1);
  });
});

it("leaves room for the button that comes once the county is left, and not for it in the county", async () => {
  await open(PASADENA);
  const at = (goal: Goal): Goal => ({ ...goal, numbers: () => [from([goal.box[2], goal.box[1]], -0.02, 0.02)] });
  const [county, town] = [at(WHOLE_COUNTY), at(BURBANK)];
  const before = [view.boxFor(county), view.boxFor(town)];
  page.root.append(Object.assign(new Thing(200, 200, WIDE.width - 200, WIDE.height - 200), { dataset: { over: "county" } }));
  expect(view.boxFor(county)).toEqual(before[0]);
  expect(view.boxFor(town)).not.toEqual(before[1]);
});
