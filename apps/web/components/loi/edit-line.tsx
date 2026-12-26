"use client";

import type { LoiKey } from "@liber/validators/src/loi-terms";
import { AgentFeeEditor, CostEditor, CreditEditor, DownEditor, FinancingEditor, PriceEditor, WarrantyEditor } from "./edit-money";
import type { EditProps } from "./edit-parts";
import { AgentEditor, CompanyEditor, ContactEditor, LenderEditor } from "./edit-people";
import { CityEditor, DaysEditor, DeathEditor, ItemsEditor, PossessionEditor, WordsEditor } from "./edit-terms";
import { hintFor, LOI_FIELDS } from "./fields";
import { MONEY } from "./typed";
import { TypedField } from "./typed-field";

type FieldOf<T extends { field: LoiKey }> = T["field"];
type CostKey = FieldOf<Parameters<typeof CostEditor>[0]>;

/** The controls for one line of the letter, as the table of lines says. */
export function EditLine({ field, ...given }: Omit<EditProps, "hint"> & { field: LoiKey }) {
  const { edit, label } = LOI_FIELDS[field];
  const props = { ...given, hint: hintFor(field, given.about.role) };
  switch (edit.kind) {
    case "agent": return <AgentEditor {...props} />;
    case "agentFee": return <AgentFeeEditor {...props} />;
    case "city": return <CityEditor {...props} />;
    case "company": return <CompanyEditor {...props} field={field as "escrowCompany" | "titleCompany"} />;
    case "contact": return <ContactEditor {...props} />;
    case "cost": return <CostEditor {...props} field={field as CostKey} payers={edit.payers} />;
    case "credit": return <CreditEditor {...props} />;
    case "days": return <DaysEditor {...props} edit={edit} field={field as FieldOf<Parameters<typeof DaysEditor>[0]>} label={label} />;
    case "death": return <DeathEditor {...props} />;
    case "down": return <DownEditor {...props} />;
    case "financing": return <FinancingEditor {...props} />;
    case "items": return <ItemsEditor {...props} />;
    case "itemsCharge": {
      // Somebody else than the buyer only stands in old letters.
      const { payer } = given.opened.itemsCharge ?? {};
      return <CostEditor {...props} field="itemsCharge" payers={payer && payer !== "BUYER" ? ["BUYER", payer] : ["BUYER"]} />;
    }
    case "lender": return <LenderEditor {...props} />;
    case "possession": return <PossessionEditor {...props} />;
    case "price": return <PriceEditor {...props} />;
    case "text": return <WordsEditor {...props} edit={edit} field={field as FieldOf<Parameters<typeof WordsEditor>[0]>} label={label} />;
    case "ula": return <TypedField hideLabel={props.bare} hint={props.hint} kind={MONEY} label={label} name={field} onValue={(ulaCents) => props.onTerms({ ...props.terms, ulaCents })} optional value={props.terms.ulaCents} />;
    case "warranty": return <WarrantyEditor {...props} />;
    // The deposit is always the same.
    case "fixed": return null;
  }
}
