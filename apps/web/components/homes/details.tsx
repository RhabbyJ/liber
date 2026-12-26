"use client";

import { describes, emptied, HOME_CONDITIONS, HOME_FEATURES, LOT_UNITS, lotAsTyped, type HomeType } from "@liber/validators";
import { useState, type ReactNode } from "react";
import { listOf } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import type { TypedAddress } from "../../lib/property-address-text";
import { saveDetails } from "../../server/homes/actions";
import { Alert } from "../ui/feedback";
import { Chips, Field, Input, NumberInput, Select, SubmitButton } from "../ui/form";
import { ChangeAddress } from "./address-dialog";
import styles from "./details.module.css";
import { Part, type HomeTarget } from "./part";
import { TypeTiles } from "./type-tiles";

/** What the home is: its type and everything a buyer compares. The address stands above the page once there is one. */
export function Details({ address, facts, fromRecords, target }: { address: TypedAddress; facts: HomeFacts; fromRecords: boolean; target: HomeTarget }) {
  const { baths, beds, condition, features, hoaMonthly, lotSize, parkingSpaces, squareFeet, stories, type, yearBuilt } = facts;
  return (
    <Part
      action={saveDetails}
      asks={(typed) => {
        const to = typed.get("propertyType") as HomeType | null;
        const lost = to ? lostAs(to, facts) : [];
        if (!lost.length) return null;
        const text = `${listOf(lost)} ${lost.length > 1 || /s$/.test(lost[0]!) ? "are" : "is"} removed.`;
        return { text: text[0]!.toUpperCase() + text.slice(1), title: `Change it to ${to === "LAND" ? "land" : "a condo"}?` };
      }}
      before={address.street ? null : <div><ChangeAddress address={address} target={target} /></div>}
      id="details"
      saved={JSON.stringify([baths, beds, condition, features, hoaMonthly, lotSize, parkingSpaces, squareFeet, stories, type, yearBuilt, fromRecords])}
      target={target}
      title="Details"
    >
      {fromRecords ? <Alert action={<SubmitButton className="button secondary sm">Looks right</SubmitButton>} title="From public records.">Please check.</Alert> : null}
      <Fields facts={facts} />
    </Part>
  );
}

/** What is saved about this home and makes no sense for that type, as in the middle of a sentence. */
function lostAs(to: HomeType, { baths, beds, condition, features, lotSize, parkingSpaces, squareFeet, stories, yearBuilt }: HomeFacts) {
  const none = emptied(to);
  const facts = [
    ["bedrooms", "bedrooms", beds !== null], ["bathrooms", "baths", baths !== null], ["squareFeet", "size", squareFeet], ["yearBuilt", "year built", yearBuilt],
    ["stories", "stories", stories], ["parkingSpaces", "parking", parkingSpaces !== null], ["lotSize", "lot size", lotSize], ["condition", "condition", condition],
    ["features", "features", features.length],
  ] as const;
  return facts.filter(([name, , isThere]) => name in none && isThere).map(([, words]) => words);
}

const plain = (value: number | null) => (value === null ? "" : String(value));

/** Boxes that only some types have. The others keep what was typed, for whoever has pressed the wrong type. */
const Only = ({ children, when }: { children: ReactNode; when: boolean }) => <fieldset className={styles.only} disabled={!when} hidden={!when} role="none">{children}</fieldset>;

function Fields({ facts }: { facts: HomeFacts }) {
  const [type, setType] = useState<HomeType>(facts.type);
  const { lot: hasLot, rooms } = describes(type);
  const lot = lotAsTyped(facts.lotSize);
  return (
    <>
      <Field group label="Home type" name="propertyType"><TypeTiles defaultValue={facts.type} name="propertyType" onValue={setType} /></Field>
      <div className={styles.frame}>
        <div className={styles.facts}>
          <Only when={rooms}>
            <Field hint={type === "CONDO" ? "0 for a studio" : undefined} label="Bedrooms" name="bedrooms"><Input autoComplete="off" defaultValue={plain(facts.beds)} inputMode="numeric" maxLength={3} /></Field>
            <Field label="Bathrooms" name="bathrooms"><Input autoComplete="off" defaultValue={plain(facts.baths)} inputMode="decimal" maxLength={4} /></Field>
            <Field label="Size" name="squareFeet"><NumberInput defaultValue={facts.squareFeet} maxDigits={6} unit="sqft" /></Field>
            <Field label="Year built" name="yearBuilt"><Input autoComplete="off" defaultValue={plain(facts.yearBuilt)} inputMode="numeric" maxLength={4} /></Field>
            <Field label="Stories" name="stories"><Input autoComplete="off" defaultValue={plain(facts.stories)} inputMode="numeric" maxLength={2} /></Field>
            <Field label="Parking spaces" name="parkingSpaces"><Input autoComplete="off" defaultValue={plain(facts.parkingSpaces)} inputMode="numeric" maxLength={2} /></Field>
          </Only>
          <Only when={hasLot}>
            <Field group label="Lot" name="lotSize">
              <div className={styles.lot}>
                <Input aria-label="Lot size" autoComplete="off" defaultValue={lot.text} inputMode="decimal" maxLength={20} name="lotSize" />
                <Select aria-label="Unit" defaultValue={lot.unit} name="lotUnit">{LOT_UNITS.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}</Select>
              </div>
            </Field>
          </Only>
          <Field label="HOA per month" name="hoaMonthly"><NumberInput defaultValue={facts.hoaMonthly} maxDigits={6} money /></Field>
          <Only when={rooms}>
            <Field label="Condition" name="condition">
              <Select defaultValue={facts.condition ?? ""}>
                <option value="">Not stated</option>
                {HOME_CONDITIONS.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
          </Only>
        </div>
      </div>
      <Only when={rooms}><Field group label="Features" name="features"><Chips defaultValue={facts.features} options={[...HOME_FEATURES]} /></Field></Only>
    </>
  );
}
