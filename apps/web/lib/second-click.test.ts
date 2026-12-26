import { beforeEach, expect, it } from "vitest";
import { leaveOutSecondHalves } from "./second-click";

/** Something on the page: itself what a press is meant for, or inside of that. */
const thing = ({ inside, is = [] }: { inside?: Element; is?: string[] } = {}) => {
  const it: object = { closest: () => inside ?? it, matches: (what: string) => is.some((one) => what.includes(one)) };
  return it as unknown as Element;
};
type Listener = (event: object) => void;
let listeners: Record<string, Listener>;
let now: number;
beforeEach(() => {
  listeners = {};
  now = 10_000;
  leaveOutSecondHalves({ addEventListener: ((type: string, listener: Listener) => { listeners[type] = listener; }) as unknown as Window["addEventListener"] });
});

/** Tells the page of an event, and answers whether the page got to see it. */
function tell(type: string, event: object) {
  let arrives = true;
  listeners[type]!({ preventDefault: () => { arrives = false; }, stopImmediatePropagation() {}, ...event });
  return arrives;
}
/** A press and the click after it. */
function press(target: Element, { after = 130, detail = 1, isTrusted = true, x = 0 } = {}) {
  now += after;
  tell("pointerdown", { button: 0, clientX: x, clientY: 0, isPrimary: true, isTrusted, target, timeStamp: now });
  return tell("click", { detail, target });
}

it("leaves out the second half when something else stands there by now, for a mouse and for a finger", () => {
  for (const detail of [2, 1]) {
    const [option, map] = [thing(), thing()];
    expect([press(option, { after: 2_000 }), press(map, { detail })]).toEqual([true, false]);
    // The map zooms by the double click that follows.
    expect(tell("dblclick", { detail })).toBe(false);
    // A third press at once is no other than the second.
    expect(press(map, { detail: detail + 1 })).toBe(false);
    expect(press(map, { after: 700 })).toBe(true);
  }
});

it("lets the same button be pressed as quickly as somebody likes, also on the words inside it", () => {
  const next = thing();
  expect([press(next), press(next, { detail: 2 }), tell("dblclick", { detail: 2 }), press(thing({ inside: next }), { detail: 3 })]).toEqual([true, true, true, true]);
  // The arrow to the next buyer is a new one on every page.
  const arrows = [1, 2, 3].map(() => thing({ is: ["[data-again]"] }));
  expect(arrows.map((arrow, index) => press(arrow, { after: index ? 130 : 700 }))).toEqual([true, true, true]);
});

it("counts a double click on a switch once", () => {
  const heart = thing({ is: ["button[aria-pressed]"] });
  expect([press(heart), press(heart, { detail: 2 }), press(heart, { detail: 3 }), press(heart, { after: 600 })]).toEqual([true, false, false, true]);
});

it("takes a press for what it is when it comes later or somewhere else", () => {
  const [remove, below, beside] = [thing(), thing(), thing()];
  press(remove);
  expect(press(below, { after: 600 })).toBe(true);
  expect(press(beside, { x: 60 })).toBe(true);
});

it("counts a label and its box as one, and lets the box hear of it", () => {
  const box = thing({ is: ["[type=checkbox]"] });
  const label = Object.assign(thing(), { control: box });
  expect([press(label), tell("click", { detail: 1, target: box })]).toEqual([true, true]);
  expect(press(label, { detail: 2 })).toBe(false);
});

it("never stands in the way of the keyboard", () => {
  const [open, submit] = [thing(), thing()];
  press(open);
  // Enter clicks without a press, and so do scripts and screen readers.
  expect(tell("click", { detail: 0, target: submit })).toBe(true);
  tell("pointerdown", { button: 0, clientX: 0, clientY: 0, isPrimary: true, isTrusted: true, target: submit, timeStamp: now + 100 });
  expect(tell("click", { detail: 0, target: submit })).toBe(true);
});

it("takes a press that is done again for the first one, and the next one for its second half", () => {
  const heart = thing({ is: ["button[aria-pressed]"] });
  // Nothing answered yet when it was pressed (early.ts).
  press(heart);
  expect([press(heart, { isTrusted: false }), press(heart, { detail: 2 })]).toEqual([true, false]);
});
