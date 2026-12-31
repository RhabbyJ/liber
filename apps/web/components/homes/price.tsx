"use client";

import { LOWEST_PRICE } from "@liber/validators";
import Link from "next/link";
import { startTransition, Suspense, use, useEffect, useMemo, useRef, useState } from "react";
import { countOf, money } from "../../lib/format";
import { PRICE_STOPS } from "../../lib/price-stops";
import { fitsAt, mostFits, type FitSteps } from "../../lib/search-curve";
import { useLater } from "../../lib/use-later";
import { savePrice } from "../../server/homes/actions";
import { PriceBars } from "../search/price-bars";
import { Skeleton } from "../ui/feedback";
import { Field, NumberInput } from "../ui/form";
import { Part, type HomeTarget } from "./part";
import styles from "./price.module.css";

type Props = {
  /** How many fit at the saved price. */
  buyers: { close: number; exact: number } | null;
  /** How many fit at every other one. The page does not wait for it. Null when there is nothing to compare. */
  demand: Answer | null;
  /** That comes with their first verified home. */
  later: boolean;
  price: number | null;
  /** Somebody was invited to this home, or talks about it. */
  shared: boolean;
};
type Answer = Promise<FitSteps | null>;

/** One number, and what it does: how many buyers fit, at this price and at every other. */
export function Price({ demand, shared, target, ...props }: Props & { target: HomeTarget }) {
  // The boxes are made anew after every save and every Undo. The last answer stays until the next one is here, so no bar blinks.
  const [known, setKnown] = useState<{ answer: Answer; steps: FitSteps | null } | null>(null);
  const coming = useMemo(() => demand && safe(demand), [demand]);
  useEffect(() => {
    let current = true;
    void coming?.then((steps) => { if (current) startTransition(() => setKnown({ answer: coming, steps })); });
    return () => { current = false; };
  }, [coming]);
  return (
    <Part
      action={savePrice}
      asks={(typed) => farOff(Number(typed.get("price")), props.price, shared)}
      before={shared ? <p className={styles.shared}>Buyers you&apos;ve invited will hear of a new price.</p> : null}
      id="price"
      saved={String(props.price)}
      target={target}
      title="Price"
    >
      <Asking {...props} answer={coming && (known?.answer ?? coming)} homeId={target.homeId} steps={coming && known ? known.steps : undefined} />
    </Part>
  );
}

/** A digit too many or too few. Ten minutes later every buyer who was invited would hear of it. */
export function farOff(to: number, from: number | null, shared: boolean) {
  if (from === null || to < LOWEST_PRICE || (to >= from / 2 && to <= from * 2)) return null;
  const text = `That's ${money(Math.abs(to - from))} ${to < from ? "less" : "more"} than now.${shared ? " Buyers you've invited will hear of it." : ""}`;
  return { harmless: true, text, title: `Save ${money(to)}?` };
}

/** A lost connection costs the bars, not the page. */
const safe = (demand: Answer): Answer => new Promise((resolve) => { demand.then(resolve, () => resolve(null)); });

function Asking({ answer, buyers, homeId, later, price, steps }: Omit<Props, "demand" | "shared"> & {
  answer: Answer | null;
  homeId: string;
  /** What the answer says. Undefined until it is here. */
  steps: FitSteps | null | undefined;
}) {
  const [typed, setTyped] = useState(price);
  const [heard, setHeard] = useState<number | null>(null);
  const hearLater = useLater(setHeard);
  const demand = useRef<HTMLDivElement>(null);
  const touched = useRef(price);
  /** A box tells the form by itself that it has changed, a bar does not. */
  const take = (value: number | null) => {
    setTyped(value);
    demand.current?.dispatchEvent(new Event("input", { bubbles: true }));
  };

  function fit(asked: number | null) {
    const close = asked === price ? buyers?.close : 0;
    if (steps && !mostFits(steps)) return <>No buyer fits this home at any price yet{nearly(close)}</>;
    if (asked === null || asked < LOWEST_PRICE) return null;
    const exact = steps ? fitsAt(steps, asked) : asked === price ? buyers?.exact : undefined;
    return exact === undefined ? null : <Fit close={close} exact={exact} price={asked} />;
  }
  const isSaved = typed === price && Boolean(buyers?.exact || buyers?.close);
  const said = fit(typed);
  return (
    <div className={styles.asking}>
      <Field hint={said && <span className={styles.said}>{isSaved ? <Link className="link alone" href={`/?home=${encodeURIComponent(homeId)}`}>{said}</Link> : said}</span>} label="Asking price" name="price">
        <div className={styles.box}><NumberInput maxDigits={9} money onValue={(value) => { setTyped(value); hearLater(value, 800); }} value={typed} /></div>
      </Field>
      {answer ? (
        <div
          className={styles.demand}
          data-field="price"
          // The page scrolled under the finger, but the handle had already jumped to it.
          onPointerCancel={() => take(touched.current)}
          onPointerDownCapture={() => { touched.current = typed; }}
          ref={demand}
        >
          <Suspense fallback={<div className={styles.coming}><Skeleton height={158} /></div>}>
            <Demand
              answer={answer}
              onBar={(value) => { take(value); hearLater(value, 0); }}
              onSlide={setTyped}
              price={typed}
            />
          </Suspense>
        </div>
      ) : null}
      {later ? <p className="soft">Once your home is verified, you&apos;ll see here how many buyers fit at every price. You can change yours then.</p> : null}
      {/* For those who don't see the line under the box change. The slider says it by itself. */}
      <p className="visually-hidden" role="status">{heard !== null && heard === typed ? fit(heard) : null}</p>
    </div>
  );
}

/** Every price as a bar. That nobody fits at any of them is said under the box. */
function Demand({ answer, onBar, onSlide, price }: { answer: Answer; onBar: (price: number) => void; onSlide: (price: number | null) => void; price: number | null }) {
  const steps = use(answer);
  const [over, setOver] = useState<number | null>(null);
  const bars = useMemo(() => PRICE_STOPS.map((stop) => fitsAt(steps ?? [], stop)), [steps]);
  const most = steps && mostFits(steps);
  if (!most) return null;
  return (
    <>
      <p className={styles.highest}>
        {/* The chosen price has its line under the box. */}
        {over === null || over === price ? <>Highest demand: <strong>{countOf(most.buyers, "buyer")}</strong> at <strong>{money(most.price)}</strong></> : <Fit exact={fitsAt(steps, over)} price={over} />}
      </p>
      {bars.slice(1).some(Boolean) ? (
        <PriceBars
          buyers={bars}
          label="Asking price"
          onBar={onBar}
          onOver={setOver}
          onSlide={onSlide}
          over={over}
          price={price}
          text={(value) => `${money(value)}, ${countOf(fitsAt(steps, value), "buyer")}`}
        />
      ) : null}
    </>
  );
}

const nearly = (close = 0) => (close ? `, ${close} ${close === 1 ? "comes" : "come"} close` : "");

function Fit({ close, exact, price }: { close?: number | undefined; exact: number; price: number }) {
  if (!exact) return <>No buyer fits at <strong>{money(price)}</strong>{nearly(close)}</>;
  // One piece of text with its spaces. A space that stands alone is left out where the words are read out.
  return <><strong>{countOf(exact, "buyer")}</strong>{exact === 1 ? " fits at " : " fit at "}<strong>{money(price)}</strong></>;
}
