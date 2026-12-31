"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { pause, publish } from "../../server/buyer/actions";
import { call } from "../ui/call";
import { useSending } from "../ui/sending";
import { toast, toastRefusal } from "../ui/toast";
import styles from "./my-profile.module.css";
import { Trouble, type Refusal } from "./trouble";

/** What is happening. `now` changes with it: the button that was pressed is gone by then, so the keyboard goes on at the new state. */
export function Happening({ children, now }: { children: ReactNode; now: string }) {
  const ref = useRef<HTMLElement>(null);
  const known = useRef(now);
  useEffect(() => {
    if (known.current === now) return;
    known.current = now;
    if (!document.activeElement || document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, [now]);
  return <aside aria-label="What is happening" className={styles.rail} ref={ref} tabIndex={-1}>{children}</aside>;
}

/** The one switch of a published profile. It turns at once, and back when it could not be done. The last press counts. */
export function FindableSwitch({ on }: { on: boolean }) {
  const [wished, setWished] = useState(on);
  /** While an answer is on its way: what was pressed last. Something else than what was asked for goes out after it. */
  const wish = useRef<boolean | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, send] = useSending();
  const shown = pending ? wished : on;

  function turn(next: boolean) {
    const isUnderWay = wish.current !== null;
    wish.current = next;
    setRefusal(null);
    setWished(next);
    if (isUnderWay) return;
    send(async (isHere) => {
      let asked = next;
      let result = await call(asked ? publish : pause);
      while (result.ok && asked !== wish.current) {
        asked = !asked;
        result = await call(asked ? publish : pause);
      }
      wish.current = null;
      if (result.ok) toast(result.message!, { label: "Undo", onClick: () => turn(!asked) }, "findable");
      else if (isHere()) setRefusal(result);
      else toastRefusal(result); // "Undo" can also be pressed on another page
    });
  }

  return (
    <div>
      <label className={styles.switch}>
        <span className="row-text">
          <strong>{shown ? "Sellers can find you" : "Paused"}</strong>
          <span className="meta" id="findable-text">
            {shown ? "They see this profile and can invite you." : <><span className={styles.whole}>Sellers can&apos;t find you.</span> <span className={styles.whole}>Your chats go on.</span></>}
          </span>
        </span>
        {/* Without "off" some browsers put it back to where it stood when somebody left the page. */}
        <input
          aria-describedby="findable-text"
          aria-label="Sellers can find you"
          autoComplete="off"
          checked={shown}
          className="switch"
          onChange={(event) => turn(event.target.checked)}
          role="switch"
          type="checkbox"
        />
      </label>
      {refusal ? <Trouble refusal={refusal} /> : null}
    </div>
  );
}

/** For a profile that went offline by itself and is complete again. `first`: it never was online, and goes to its own page then. */
export function PublishAgain({ first = false }: { first?: boolean }) {
  const router = useRouter();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, send] = useSending();

  function press() {
    if (pending) return;
    setRefusal(null);
    send(async (isHere) => {
      const result = await call(publish);
      if (result.ok && result.next && isHere()) return () => router.push(result.next!);
      if (result.ok) toast(result.message!);
      else if (isHere()) setRefusal(result);
      else toastRefusal(result);
    });
  }

  return (
    <>
      <button className={first ? "button lg" : "button"} data-busy={pending ? "" : undefined} onClick={press} type="button">{first ? "Publish my profile" : "Publish again"}</button>
      {refusal ? <Trouble refusal={refusal} /> : null}
    </>
  );
}
