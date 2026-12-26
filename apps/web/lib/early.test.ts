import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { doEarlyAgain, noteEarly, type Early } from "./early";

type Listener = (event: { clientX?: number; clientY?: number; isTrusted?: boolean; target: unknown; type: string }) => void;
/** What React hears, in this order. */
let heard: string[];
/** Of the window. They hear of everything before React does. */
let first: Record<string, Listener[]>;
/** What waits, and for how many milliseconds. */
let waiting: { pause: number; run: () => void }[];
let now: number;

/** What a script says. Everything else in here is done by a person. */
class Told { constructor(readonly type: string) {} }

/** Something on the page. `there`: React answers for it. Before that it stops every event on its way. */
class Thing {
  isConnected = true;
  form: { method: string } | null = null;
  /** What React does then. */
  next?: () => void;
  #own: Record<string, () => void> = {};
  constructor(readonly name: string, readonly type: string, public there = false) {}
  addEventListener(type: string, listener: () => void) { this.#own[type] = listener; }
  removeEventListener(type: string) { delete this.#own[type]; }
  closest(what: string) { return what === "button" && this instanceof Button ? this : null; }
  dispatchEvent(event: { type: string }) {
    for (const listener of first[event.type] ?? []) listener(this.told(event));
    this.arrives(event.type);
  }
  told(event: { type: string }) { return { clientX: 5, clientY: 5, isTrusted: !(event instanceof Told), target: this, type: event.type }; }
  /** At React, after the window has heard of it. */
  arrives(type: string) {
    if (!this.there) return;
    const words = this.hears(type);
    if (words) { heard.push(`${this.name}${words}`); this.next?.(); }
    this.#own[type]?.();
  }
  hears(type: string): string | null { return type && null; }
  /** React works on this part of the page. */
  mark() { Object.assign(this, { __reactFiber$x: {} }); }
}
class Button extends Thing {
  override hears(type: string) { return type === "click" ? " pressed" : null; }
}
/** React only listens to what is different from what it noted when it took the box over. */
class Box extends Thing {
  _valueTracker?: { setValue: (value: string) => void };
  #noted = "";
  #value: string;
  constructor(name: string, readonly defaultValue: string, type = "text") {
    super(name, type);
    this.#value = defaultValue;
  }
  get value() { return this.#value; }
  set value(value: string) { this.#value = value; }
  override mark({ over = false } = {}) {
    super.mark();
    if (over) this.#value = this.defaultValue;
    this.#noted = this.#value;
    this._valueTracker = { setValue: (value) => { this.#noted = value; } };
  }
  override hears(type: string) {
    if (type === "focusout") return " left";
    if (type !== "input" || (this.type !== "file" && this.#noted === this.#value)) return null;
    this.#noted = this.#value;
    return `: ${this.#value}`;
  }
  /** Somebody types here. */
  type_(value: string) { this.#value = value; this.dispatchEvent({ type: "input" }); }
}
class Tick extends Thing {
  _valueTracker?: object;
  /** With the same name: the browser takes their tick away. */
  others: Tick[] = [];
  #noted: boolean;
  #now: boolean;
  constructor(name: string, readonly defaultChecked: boolean, type = "checkbox") {
    super(name, type);
    this.#noted = this.#now = defaultChecked;
  }
  get checked() { return this.#now; }
  set checked(value: boolean) { this.#now = this.#noted = value; }
  override mark() { super.mark(); this.#noted = this.#now; this._valueTracker = {}; }
  override hears(type: string) {
    if (type !== "click" || this.#noted === this.#now) return null;
    this.#noted = this.#now;
    return `: ${this.#now}`;
  }
  press(click = { type: "click" }) {
    this.#now = this.type === "radio" || !this.#now;
    for (const other of this.others) if (other !== this) other.#now = false;
    this.dispatchEvent(click);
    // This is the browser itself, whoever has pressed.
    this.dispatchEvent({ type: "input" });
  }
  /** What a script does. */
  click() { this.press(new Told("click")); }
  /** Somebody has prevented the click. */
  takeBack() { this.#now = !this.#now; }
}
class List extends Thing {
  options = [];
  constructor(name: string, public selectedIndex: number) { super(name, "select-one"); }
  override hears(type: string) { return type === "change" ? `: ${this.selectedIndex}` : null; }
  choose(index: number) { this.selectedIndex = index; for (const type of ["input", "change"]) this.dispatchEvent({ type }); }
}

const arrive = (...things: Thing[]) => { for (const thing of things) { thing.mark(); thing.there = true; } };
const early = () => (window as unknown as { early: Early }).early;
const settle = () => new Promise(setImmediate);
/** The first scripts are there. */
const begin = async () => {
  Object.assign(document, { __reactContainer$x: {} });
  doEarlyAgain(early());
  await settle();
};
const nextFrame = async () => { for (const { run } of waiting.splice(0)) run(); await settle(); };

beforeEach(() => {
  [heard, first, waiting, now] = [[], {}, [], 1_000];
  vi.stubGlobal("addEventListener", (type: string, listener: Listener) => { (first[type] ??= []).push(listener); });
  vi.stubGlobal("document", { activeElement: null });
  for (const name of ["Event", "FocusEvent", "MouseEvent", "PointerEvent"]) vi.stubGlobal(name, Told);
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("setTimeout", (run: () => void, pause = 0) => { waiting.push({ pause, run }); });
  vi.stubGlobal("window", {});
  // As on the page: as text, which knows nothing of this file.
  (0, eval)(`(${String(noteEarly)})()`);
});
afterEach(() => { vi.unstubAllGlobals(); });

it("does again what was typed, ticked, chosen and pressed, one after the other", async () => {
  const [name, house, rooms, when, send] = [new Box("name", ""), new Tick("house", false), new Tick("3+", false, "radio"), new List("when", 0), new Button("Send", "button")];
  name.type_("Vera");
  house.press();
  rooms.press();
  when.choose(2);
  send.dispatchEvent({ type: "click" });
  expect(heard).toEqual([]);
  arrive(name, house, rooms, when, send);
  await begin();
  // A box is only left once the others are filled too: of two prices the lower one may be typed first.
  expect(heard).toEqual(["name: Vera", "house: true", "3+: true", "when: 2", "name left", "Send pressed"]);
  expect([name.value, house.checked, rooms.checked, when.selectedIndex, early().done.size]).toEqual(["Vera", true, true, 2, 0]);
});

it("brings back what React has written over, also in the middle of a word", async () => {
  const plans = new Box("plans", "Soon", "textarea");
  Object.assign(document, { activeElement: plans });
  plans.type_("Soon, with a gar");
  await begin();
  plans.mark({ over: true });
  plans.there = true;
  expect(plans.value).toBe("Soon");
  for (const listener of first.keydown!) listener({ target: plans, type: "keydown" });
  expect([plans.value, heard]).toEqual(["Soon, with a gar", ["plans: Soon, with a gar"]]);
});

it("waits for each part of the page, and sends nothing before it is filled in", async () => {
  const [words, send] = [new Box("words", ""), new Button("Send", "button")];
  words.type_("Hello");
  send.dispatchEvent({ type: "click" });
  arrive(send);
  await begin();
  await nextFrame();
  // React works on this part, but has not finished it.
  words.mark();
  await nextFrame();
  expect(heard).toEqual([]);
  // Each question makes React draw the whole part.
  expect(waiting.map(({ pause }) => pause)).toEqual([200]);
  words.there = true;
  await nextFrame();
  expect(heard).toEqual(["words: Hello", "words left", "Send pressed"]);
  await nextFrame();
  expect(waiting).toEqual([]);
});

it("counts a press once that React hears by itself, and before it what was typed", async () => {
  const [words, send] = [new Box("words", ""), new Button("Send", "button")];
  words.type_("Hello");
  send.dispatchEvent({ type: "click" });
  await begin();
  // React has taken over, and nobody has asked since. Between two listeners the browser does what waits.
  arrive(words, send);
  for (const listener of first.click!) { listener(send.told({ type: "click" })); await settle(); }
  send.arrives("click");
  await nextFrame();
  expect(heard).toEqual(["words: Hello", "words left", "Send pressed"]);
});

it("takes a press back when somebody goes on in that form, but not for what is done again there", async () => {
  const [form, other] = [{ method: "dialog" }, { method: "dialog" }];
  const [words, plans, send, garage, next] = [new Box("words", ""), new Box("plans", ""), new Button("Send", "submit"), new Tick("garage", false), new Button("Continue", "submit")];
  for (const thing of [words, send]) thing.form = form;
  for (const thing of [garage, next]) thing.form = other;
  words.type_("Hi, could we");
  garage.press();
  for (const button of [send, next]) button.dispatchEvent({ type: "click" });
  plans.type_("Soon");
  words.type_("Hi, could we me");
  arrive(words, plans, send, garage, next);
  await begin();
  expect(heard).toEqual(["words: Hi, could we me", "garage: true", "words left", "Continue pressed", "plans: Soon", "plans left"]);
});

it("lets React draw before the next one, and holds up no other words", async () => {
  const [price, plans, next] = [new Box("price", ""), new Box("plans", ""), new Button("Continue", "button")];
  let drawn = "nothing";
  price.next = () => queueMicrotask(() => { drawn = price.value; });
  next.next = () => heard.push(`with ${drawn}`);
  plans.type_("Soon");
  price.type_("1.05m");
  next.dispatchEvent({ type: "click" });
  arrive(price, next);
  await begin();
  expect(heard).toEqual(["price: 1.05m", "price left"]);
  arrive(plans);
  await nextFrame();
  expect(heard.slice(2)).toEqual(["plans: Soon", "plans left", "Continue pressed", "with 1.05m"]);
});

it("leaves to React what it hears by itself", async () => {
  const [name, garage, when, letter, heart] = [new Box("name", ""), new Tick("garage", false), new List("when", 0), new Box("letter", "", "file"), new Button("heart", "button")];
  await begin();
  arrive(name, garage, when, letter, heart);
  name.type_("Vera");
  garage.press();
  when.choose(1);
  letter.type_("letter.pdf");
  heart.dispatchEvent({ type: "click" });
  await nextFrame();
  expect(heard).toEqual(["name: Vera", "garage: true", "when: 1", "letter: letter.pdf", "heart pressed"]);
});

it("notices when React takes a box over with the very change that is made there", async () => {
  const [name, garage] = [new Box("name", ""), new Tick("garage", false)];
  await begin();
  // Nothing of it is there when the event begins, and all of it when the event arrives.
  for (const thing of [name, garage]) first[thing === name ? "input" : "click"]!.push(({ target }) => { if (target === thing && !thing.there) arrive(thing); });
  name.type_("Vera");
  garage.press();
  expect(heard).toEqual([]);
  await nextFrame();
  expect(heard).toEqual(["name: Vera", "garage: true", "name left"]);
});

it("presses once however often somebody pressed, and forgets a tick that was taken back", async () => {
  const [bell, garage] = [new Button("bell", "button"), new Tick("garage", false)];
  for (let times = 0; times < 3; times += 1) bell.dispatchEvent({ type: "click" });
  garage.press();
  garage.press();
  arrive(bell, garage);
  await begin();
  expect(heard).toEqual(["bell pressed"]);
});

it("knows how a tick stands after the second half of a double click was left out", async () => {
  const garage = new Tick("garage", false);
  garage.press();
  garage.press();
  garage.takeBack();
  await nextFrame();
  arrive(garage);
  await begin();
  expect([garage.checked, heard]).toEqual([true, ["garage: true"]]);
});

it("keeps only the last of several choices that exclude each other", async () => {
  const choose = async (...presses: number[]) => {
    const rooms = [true, false, false].map((isFirst) => new Tick("rooms", isFirst, "radio"));
    for (const one of rooms) one.others = rooms;
    for (const index of presses) rooms[index]!.press();
    arrive(...rooms);
    await begin();
    return rooms.findIndex(({ checked }) => checked);
  };
  // Back to what stood there, back to an earlier one, on to another one.
  expect([await choose(1, 0), await choose(1, 2, 1), await choose(1, 2)]).toEqual([0, 1, 2]);
  expect(heard).toEqual(["rooms: true", "rooms: true"]);
});

it("gives up a press after ten seconds, or with its button, and never what was typed", async () => {
  const [bell, gone, name] = [new Button("bell", "button"), new Button("gone", "button"), new Box("name", "")];
  bell.dispatchEvent({ type: "click" });
  now += 9_000;
  gone.dispatchEvent({ type: "click" });
  name.type_("Vera");
  gone.isConnected = false;
  now += 1_500;
  arrive(bell, gone, name);
  await begin();
  expect(heard).toEqual(["name: Vera", "name left"]);
});

it("never does again what it did again itself, or what only looks like typing", async () => {
  /** On the page, but not of React's: the bars of a price, or a box that an extension of the browser has put there. */
  class Stranger extends Thing {
    override hears(type: string) {
      if (heard.length > 9) throw new Error("It never ends.");
      return type === "input" || type === "click" ? ` ${type}` : null;
    }
  }
  const bars = new Stranger("bars", "", true);
  const [box, tick] = [new Stranger("box", "text", true), new Stranger("tick", "checkbox", true)];
  Object.assign(box, { defaultValue: "", value: "Vera" });
  Object.assign(tick, { checked: true, defaultChecked: false });
  await begin();
  for (const thing of [bars, box]) thing.dispatchEvent({ type: "input" });
  tick.dispatchEvent({ type: "click" });
  await nextFrame();
  await nextFrame();
  expect([heard, waiting]).toEqual([["bars input", "box input", "tick click"], []]);
});

it("leaves a form to the browser that can send it by itself", async () => {
  const [log, next, send] = [new Button("Log in", "submit"), new Button("Continue", "submit"), new Button("Send", "submit")];
  log.form = { method: "post" };
  next.form = { method: "get" };
  send.form = { method: "dialog" };
  for (const button of [log, next, send]) button.dispatchEvent({ type: "click" });
  arrive(log, next, send);
  await begin();
  expect(heard).toEqual(["Send pressed"]);
});
