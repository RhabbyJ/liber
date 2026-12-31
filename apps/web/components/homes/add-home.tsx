"use client";

import type { HomeType } from "@liber/validators";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormAction } from "../../lib/action-result";
import { spreadAddress, type TypedAddress } from "../../lib/property-address-text";
import { currentPerson } from "../../lib/whose-tab";
import { addHome } from "../../server/homes/actions";
import { store, stored } from "../invites/draft";
import { ActionForm, Field, Input, SubmitButton } from "../ui/form";
import styles from "./add-home.module.css";
import { AddressCombobox } from "./address-combobox";
import { AddressFields } from "./address-fields";
import { TypeTiles } from "./type-tiles";

type Step = "byHand" | "picked" | "search";

const NOWHERE: TypedAddress = { city: "", street: "", unit: "", zip: "" };
const keyNow = () => `new-home:${currentPerson()}`;
const stepNow = () => (history.state as { step?: Step } | null)?.step ?? "search";

/** What stood in the second step before a reload. The browser itself remembers which step it was. */
function before(): { address: TypedAddress; type?: HomeType } | null {
  if (stepNow() === "search") return null;
  try { return JSON.parse(stored(keyNow()) ?? "null"); } catch { return null; }
}

/** Several condos share one street address. A unit that was typed already is shown with every kind of home. */
const hasUnit = ({ unit }: TypedAddress, type?: HomeType) => Boolean(unit.trim()) || type === "CONDO" || type === "MANUFACTURED" || type === "TOWNHOUSE";

/** Adds a home: the address first, in one box. Then what kind of home it is, and only where there can be one its unit. */
export function AddHome({ autoFocus = false, next }: { autoFocus?: boolean; next?: string }) {
  const [text, setText] = useState("");
  const [address, setAddress] = useState(NOWHERE);
  const [type, setType] = useState<HomeType>();
  /** Only decided with the address and the type: the box does not go away when somebody empties it. */
  const [asksForUnit, setAsksForUnit] = useState(false);
  const [step, setStep] = useState<Step>("search");
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  /** An address was chosen, so whoever sees the first box again wants another one. */
  const again = useRef(false);

  useLayoutEffect(() => {
    const kept = before();
    if (!kept) return;
    again.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server cannot know it, and the first picture has to be the server's
    setAddress(kept.address);
    setType(kept.type);
    setAsksForUnit(hasUnit(kept.address, kept.type));
    setStep(stepNow());
  }, []);
  useEffect(() => { if (step !== "search") store(keyNow(), JSON.stringify({ address, type })); }, [address, step, type]);

  useEffect(() => {
    if (step === "picked") box.current?.focus();
    if (step !== "search" || !again.current) return;
    const line = box.current?.querySelector("input");
    line?.focus();
    line?.select();
  }, [step]);

  // For Back and Forward the second step is a page of its own. Nothing about the home stands in its address.
  useEffect(() => {
    const onMove = () => setStep(stepNow());
    window.addEventListener("popstate", onMove);
    return () => window.removeEventListener("popstate", onMove);
  }, []);
  function goOn(to: Step, chosen: TypedAddress) {
    history.pushState({ step: to }, "");
    again.current = true;
    setAddress(chosen);
    setAsksForUnit(hasUnit(chosen, type));
    setStep(to);
  }
  function goBack() {
    setStep("search");
    history.back();
  }

  const add: FormAction<{ next?: string }> = async (_previous, form) => {
    const typed = step === "byHand" ? spreadAddress(address) : address;
    setAddress(typed);
    for (const [name, value] of Object.entries(typed)) form.set(name, value);
    const result = await addHome(null, form);
    if (result.ok) store(keyNow(), null);
    return result.ok ? { ...result, data: { next: result.next }, next: undefined } : result;
  };

  if (step === "search") {
    return (
      <div className={styles.search} ref={box}>
        <Field hideLabel label="Address" name="street">
          <AddressCombobox
            autoFocus={autoFocus}
            onManual={() => goOn("byHand", spreadAddress({ ...NOWHERE, street: text }))}
            onPick={({ city, label, street, zip }) => {
              const { unit } = spreadAddress({ ...NOWHERE, street: text });
              setText(label);
              goOn("picked", { city, street, unit: unit || (street === address.street ? address.unit : ""), zip });
            }}
            onText={setText}
            placeholder="Enter the address"
            size="lg"
            text={text}
          />
        </Field>
      </div>
    );
  }
  return (
    <ActionForm
      action={add}
      className={styles.form}
      fields={next ? { next } : undefined}
      noValidate
      // In the place of this step: Back does not lead to a form that is done with.
      onSuccess={({ data }) => { if (data?.next) router.replace(data.next); }}
    >
      {step === "byHand" ? <AddressFields onAddress={setAddress} value={address} /> : (
        <div className={styles.chosen} ref={box} tabIndex={-1}>
          <div><strong>{address.street}</strong><span className="soft">{address.city}, CA {address.zip}</span></div>
          <button className="button ghost sm" onClick={goBack} type="button">Change</button>
        </div>
      )}
      <Field group label="What kind of home is it?" name="type">
        <TypeTiles defaultValue={type} name="type" onValue={(kind) => { setType(kind); setAsksForUnit(hasUnit(address, kind)); }} />
      </Field>
      {step === "picked" && asksForUnit ? (
        <div className={styles.unit}>
          <Field hint="Leave it empty if there is none." label="Which unit?" name="unit">
            <Input autoComplete="off" maxLength={20} onChange={({ target }) => setAddress((now) => ({ ...now, unit: target.value }))} placeholder="4B" value={address.unit} />
          </Field>
        </div>
      ) : null}
      <div className={styles.foot}>
        {step === "byHand" ? <button className="button secondary" onClick={goBack} type="button">Search again</button> : null}
        <SubmitButton>Add home</SubmitButton>
      </div>
    </ActionForm>
  );
}
