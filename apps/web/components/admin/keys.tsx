"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog, DialogBody } from "../ui/dialog";
import styles from "./keys.module.css";

const KEY = "liber-admin-keys";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function isOn() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}
function turn(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, "off");
  } catch {
    // Without storage they stay as they are.
  }
  for (const listener of listeners) listener();
}

/** Where letters are letters: in whatever one types into, and while something else asks for an answer. */
const TYPING = "input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable], dialog, [role=dialog], [popover]";
const isShown = (element: Element) => element.getClientRects().length > 0;
const letterOf = (element: Element) => element.getAttribute("aria-keyshortcuts") ?? "";
const nameOf = (element: Element) => element.getAttribute("aria-label") ?? element.getAttribute("title") ?? element.textContent ?? "";
/** What can be reached by a key on this page. Each button says itself which one is its own. */
const targets = () => [...document.querySelectorAll<HTMLElement>("[aria-keyshortcuts]")].filter(isShown);

/** Decides, goes on and looks closer without the mouse, for whoever goes through forty cases. "?" shows how. */
export function Keys() {
  const on = useSyncExternalStore(subscribe, isOn, () => true);
  const [list, setList] = useState<{ letter: string; name: string }[] | null>(null);
  /** The document somebody looked into last: closer and turn are about that one. */
  const paper = useRef<Element | null>(null);

  function show() {
    const all = targets().map((target) => ({ letter: letterOf(target), name: nameOf(target).trim() }));
    setList(all.filter(({ letter }, index) => all.findIndex((one) => one.letter === letter) === index));
  }

  useEffect(() => {
    const look = ({ target }: FocusEvent) => { if (target instanceof Element) paper.current = target.closest("[data-paper]") ?? paper.current; };
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.key.length !== 1) return;
      if (event.target instanceof Element && event.target.closest(TYPING)) return;
      if (event.key === "?") { event.preventDefault(); show(); return; }
      if (!on) return;
      const letter = event.key === "=" ? "+" : event.key.toUpperCase();
      const asking = document.querySelector("[data-asking]") !== null;
      const found = targets().filter((one) => letterOf(one) === letter && (!asking || one.closest("[data-paper]")));
      const target = found.find((one) => paper.current?.contains(one)) ?? found[0];
      if (!target) return;
      event.preventDefault();
      if (target.matches("a, button")) target.click(); else target.focus();
    };
    document.addEventListener("focusin", look);
    document.addEventListener("keydown", press);
    return () => {
      document.removeEventListener("focusin", look);
      document.removeEventListener("keydown", press);
    };
  }, [on]);

  return (
    <>
      <button aria-haspopup="dialog" aria-label="Keys" className={`icon-button ${styles.open}`} onClick={show} title="Keys" type="button">?</button>
      <Dialog onClose={() => setList(null)} open={list !== null} title="Keys">
        <DialogBody>
          <dl className={styles.keys}>
            {list?.map(({ letter, name }) => <div key={letter}><dt><kbd>{letter}</kbd></dt><dd>{name}</dd></div>)}
            <div><dt><kbd>?</kbd></dt><dd>This list</dd></div>
          </dl>
          {list?.some(({ letter }) => letter === "1") ? <p className="meta">In a document the arrow keys move it. Shift+Tab leads out again.</p> : null}
          <label className={styles.use}><input checked={on} className="switch" onChange={({ currentTarget: { checked } }) => turn(checked)} type="checkbox" />Use these keys</label>
        </DialogBody>
      </Dialog>
    </>
  );
}
