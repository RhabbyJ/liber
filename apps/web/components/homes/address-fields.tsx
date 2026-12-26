"use client";

import { useEffect, useRef } from "react";
import { loadAreas } from "../../lib/areas";
import { cityOf, spreadAddress, type TypedAddress } from "../../lib/property-address-text";
import { Field, Input } from "../ui/form";
import { AddressCombobox } from "./address-combobox";
import styles from "./address-fields.module.css";

type Props = {
  autoFocus?: boolean;
  /** Changes what stands there by then: somebody types on while the list of places is loading. */
  onAddress: (change: (now: TypedAddress) => TypedAddress) => void;
  value: TypedAddress;
};

/** A whole address by hand. The street suggests addresses, and a ZIP code fills in its city as long as nobody typed one. */
export function AddressFields({ autoFocus = false, onAddress, value }: Props) {
  /** The city of the last ZIP code. Whatever else stands in the box was typed. */
  const known = useRef("");
  const zip = value.zip.trim();
  useEffect(() => {
    if (!/^\d{5}$/.test(zip)) return;
    let isWanted = true;
    loadAreas().then(({ areas }) => {
      const area = areas.find(({ name, type }) => type === "zip" && name === zip);
      const city = area && cityOf(area, areas);
      if (!city || !isWanted) return;
      const before = known.current;
      known.current = city;
      onAddress((now) => (!now.city.trim() || now.city === before ? { ...now, city } : now));
    }, () => undefined);
    return () => { isWanted = false; };
  }, [onAddress, zip]);

  const root = useRef<HTMLDivElement>(null);
  /** A box tells the form by itself that it has changed, not when it was filled for somebody. What was said about it is over then, too. */
  const filled = (...names: (keyof TypedAddress)[]) => {
    for (const name of names) root.current?.querySelector(`[name="${name}"]`)?.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const set = (part: Partial<TypedAddress>) => onAddress((now) => ({ ...now, ...part }));
  return (
    <div className={styles.fields} ref={root}>
      <Field full label="Street address" name="street">
        <AddressCombobox
          autoFocus={autoFocus}
          onLeave={() => {
            const next = spreadAddress(value);
            onAddress(spreadAddress);
            filled(...(["city", "unit", "zip"] as const).filter((name) => next[name] !== value[name]));
          }}
          onPick={({ city, street, zip }) => {
            onAddress((now) => ({ city, street, unit: spreadAddress(now).unit, zip }));
            filled("city", "zip");
          }}
          onText={(street) => set({ street })}
          text={value.street}
        />
      </Field>
      <Field label="Unit" name="unit" optional><Input autoComplete="off" maxLength={20} onChange={(event) => set({ unit: event.target.value })} placeholder="4B" value={value.unit} /></Field>
      <Field label="ZIP code" name="zip"><Input autoComplete="off" inputMode="numeric" maxLength={10} onChange={(event) => set({ zip: event.target.value })} value={value.zip} /></Field>
      <Field full label="City" name="city"><Input autoComplete="off" maxLength={60} onChange={(event) => set({ city: event.target.value })} value={value.city} /></Field>
    </div>
  );
}
