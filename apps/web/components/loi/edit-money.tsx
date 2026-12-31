"use client";

import { bpsOf, LOI_LONGEST, paidBy, withFinancing, withPayer, type LoiCost, type LoiFinancing, type LoiKey, type LoiPayer, type LoiTerms } from "@liber/validators/src/loi-terms";
import { useRef } from "react";
import { exactMoney } from "../../lib/format";
import { Field, Segments, Select } from "../ui/form";
import { Check, TextField, type EditProps } from "./edit-parts";
import styles from "./edit.module.css";
import { amountAt, LOANS, payerWords, shareOf } from "./fields";
import { COMMISSION, MONEY, RATE, SHARE, YEARS } from "./typed";
import { TypedField } from "./typed-field";

const dollars = (cents: number) => exactMoney(cents / 100);

/** The down payment of a buyer stays what they said. A seller's counter keeps the share: see proposalOf(). */
export function PriceEditor({ about: { askingPrice, version }, bare, base, errors, onTerms, terms }: EditProps) {
  const { price } = terms;
  const asking = askingPrice ? Math.round(askingPrice * 100) : null;
  const apart = asking && price ? price - asking : 0;
  const moved = base?.price && price ? price - base.price : 0;
  return (
    <TypedField
      error={errors?.value}
      hideLabel={bare}
      kind={MONEY}
      label="Price"
      large
      name="price"
      onValue={(next) => onTerms({ ...terms, price: next })}
      question={asking && price ? (price * 2 < asking ? "That is less than half of the asking price. Is it right?" : price > asking * 2 && "That is more than twice the asking price. Is it right?") : null}
      says={moved ? `${dollars(Math.abs(moved))} ${moved > 0 ? "more" : "less"} than ${version}` : asking && price ? apart ? `${dollars(Math.abs(apart))} ${apart > 0 ? "above" : "below"} the asking price` : "That is the asking price." : undefined}
      value={price}
    />
  );
}

const NEW_WAY: Record<LoiFinancing["type"], LoiFinancing> = {
  CASH: { type: "CASH" },
  LOAN: { loan: "CONVENTIONAL", note: "", type: "LOAN" },
  SELLER: { amortizationMonths: 360, balloonMonth: null, interestOnly: false, note: "", rateBps: null, termMonths: null, type: "SELLER" },
};

export function FinancingEditor({ about: { role }, errors, onTerms, terms }: EditProps) {
  const { financing } = terms;
  // Whoever tries another way and comes back finds what they had typed.
  const tried = useRef<Partial<Record<LoiFinancing["type"], Pick<LoiTerms, "appraisalDays" | "down" | "financing" | "lender" | "loanDays">>>>({});

  function choose(type: LoiFinancing["type"]) {
    const { appraisalDays, down, lender, loanDays } = terms;
    tried.current[financing.type] = { appraisalDays, down, financing, lender, loanDays };
    const known = tried.current[type];
    onTerms(known ? { ...terms, ...known } : withFinancing(terms, NEW_WAY[type]));
  }

  return (
    <div className={styles.edit}>
      {role === "BUYER" ? (
        <Segments
          label="How you pay" onValue={(type) => choose(type as LoiFinancing["type"])}
          options={[{ label: "Loan", value: "LOAN" }, { label: "Cash", value: "CASH" }, { label: "Loan from the seller", value: "SELLER" }]} value={financing.type}
        />
      ) : null}
      {financing.type === "LOAN" ? (
        <div className={styles.pair}>
          <Field label="Kind of loan" name="loan">
            <Select onChange={(event) => onTerms({ ...terms, financing: { ...financing, loan: event.target.value as typeof financing.loan } })} value={financing.loan}>
              {(["CONVENTIONAL", "FHA", "VA", "REHAB", "OTHER"] as const).map((loan) => <option key={loan} value={loan}>{LOANS[loan]}</option>)}
            </Select>
          </Field>
          {financing.loan === "OTHER" || financing.note ? (
            <TextField
              error={errors?.note} label={financing.loan === "OTHER" ? "What kind" : "More about the loan"} max={LOI_LONGEST.otherLoan} name="loan-note" onText={(note) => onTerms({ ...terms, financing: { ...financing, note } })}
              optional={financing.loan !== "OTHER"} placeholder={financing.loan === "OTHER" ? "Loan from the family" : undefined} value={financing.note}
            />
          ) : null}
        </div>
      ) : null}
      {financing.type === "SELLER" ? <SellerLoan change={(next) => onTerms({ ...terms, financing: { ...financing, ...next } })} errors={errors} loan={financing} /> : null}
    </div>
  );
}

type FromSeller = Extract<LoiFinancing, { type: "SELLER" }>;
/** In hundredths of a percent. Above this somebody has probably meant another number. */
const HIGH_RATE = 1_500;

function SellerLoan({ change, errors, loan }: Pick<EditProps, "errors"> & { change: (next: Partial<FromSeller>) => void; loan: FromSeller }) {
  const { amortizationMonths, balloonMonth, interestOnly, note, rateBps, termMonths } = loan;
  return (
    <>
      <div className={styles.pair}>
        <TypedField
          error={errors?.rateBps} kind={RATE} label="Interest rate" name="rate" onValue={(next) => change({ rateBps: next })} placeholder="6.25%"
          question={rateBps === 0 ? "That is a loan without interest. Is it right?" : rateBps !== null && rateBps > HIGH_RATE && "That is much more than usual. Is it right?"} value={rateBps}
        />
        <TypedField error={errors?.termMonths} kind={YEARS} label="Runs for" name="term" onValue={(next) => change({ termMonths: next })} placeholder="10" value={termMonths} />
        {interestOnly ? null : (
          <TypedField
            error={errors?.amortizationMonths} hint="The payments are worked out as if the loan ran this long." kind={YEARS} label="Payments spread over" name="amortization" onValue={(next) => change({ amortizationMonths: next })}
            value={amortizationMonths}
          />
        )}
        <TypedField error={errors?.balloonMonth} hint="Everything still owed is paid at once then." kind={YEARS} label="Rest due after" name="balloon" onValue={(next) => change({ balloonMonth: next })} optional value={balloonMonth} />
      </div>
      <Check checked={interestOnly} onCheck={(next) => change({ interestOnly: next })}>The payments cover only the interest, and the loan itself is paid back at the end</Check>
      <TextField error={errors?.note} label="Anything else about this loan" max={LOI_LONGEST.loanNote} name="loan-note" onText={(next) => change({ note: next })} optional rows={2} value={note} />
    </>
  );
}

/** What a down payment means at this price: "$230,000 down and a loan of $920,000". */
function downWords({ down, price }: LoiTerms) {
  if (!down || !price) return undefined;
  const cents = amountAt(down, price);
  if (cents >= price) return undefined;
  return `${"bps" in down ? dollars(cents) : shareOf(down, price)} down and a loan of ${dollars(price - cents)}`;
}

const USUAL_SHARES = [1_000, 2_000, 2_500, 5_000].map((bps) => ({ label: `${bps / 100}%`, value: { bps } }));

export function DownEditor({ bare, errors, onTerms, terms }: EditProps) {
  const { down, price } = terms;
  /** Also when the same was typed as a sum. */
  const share = down && ("bps" in down ? down.bps : price ? bpsOf(down, price) : null);
  return (
    <div className={styles.sum}>
      <TypedField
        error={errors?.value} hideLabel={bare} kind={SHARE} label="Down payment" name="down" onValue={(next) => onTerms({ ...terms, down: next })} placeholder="20% or 230,000" says={downWords(terms)}
        usual={{ label: "Usual down payments", options: USUAL_SHARES, picked: (answer) => answer !== null && "bps" in answer && answer.bps === share }} value={down}
      />
    </div>
  );
}

export function CreditEditor({ errors, hint, onTerms, terms }: EditProps) {
  const credit = terms.credit ?? { cents: null, note: "" };
  const change = (next: Partial<typeof credit>) => onTerms({ ...terms, credit: { ...credit, ...next } });
  return (
    <div className={styles.edit}>
      <p className="soft">{hint}</p>
      <div className={styles.pair}>
        <TypedField error={errors?.cents} kind={MONEY} label="Amount" name="credit" onValue={(cents) => change({ cents })} placeholder="5,000" value={credit.cents} />
        <TextField error={errors?.note} label="What it is for" max={LOI_LONGEST.creditNote} name="credit-note" onText={(note) => change({ note })} optional placeholder="Instead of repairing the roof" value={credit.note} />
      </div>
    </div>
  );
}

type CostKey = Extract<LoiKey, "escrow" | "hoaCertificate" | "hoaDocuments" | "hoaTransfer" | "itemsCharge" | "retrofit" | "title" | "transferTax">;
/** Where LiberDoor knows what it usually costs. */
const ESTIMATED: CostKey[] = ["escrow", "title", "transferTax"];

/** Who pays for something, and what it costs once somebody knows. */
export function CostEditor({ about: { other, role }, field, hint, onTerms, payers, terms }: EditProps & { field: CostKey; payers: LoiPayer[] }) {
  const [only, ...others] = payers;
  const cost = terms[field] ?? paidBy(others.length ? null : only!);
  const { payer } = cost;
  const change = (next: LoiCost) => onTerms({ ...terms, [field]: next });
  const amount = (who: "BUYER" | "SELLER") => {
    const key = who === "BUYER" ? "buyerCents" : "sellerCents";
    const label = payer !== "SPLIT" ? "Amount" : who === role ? "Your part" : `${other}'s part`;
    return <TypedField key={who} kind={MONEY} label={label} name={`${field}-${key}`} onValue={(cents) => change({ ...cost, [key]: cents })} optional value={cost[key]} />;
  };
  return (
    <div className={styles.edit}>
      {hint ? <p className="soft">{hint}</p> : null}
      {others.length ? (
        <div className={styles.payers}>
          <Segments label="Who pays" onValue={(next) => change(withPayer(cost, next as LoiPayer))} options={payers.map((one) => ({ label: payerWords(field, one), value: one }))} value={payer ?? ""} />
        </div>
      ) : null}
      {payer && payer !== "NONE" ? (
        <div>
          <div className={styles.pair}>{payer === "SPLIT" ? [amount("BUYER"), amount("SELLER")] : amount(payer)}</div>
          {field === "itemsCharge" ? null : <p className="field-hint">From a quote, if you have one. Until then it is {ESTIMATED.includes(field) ? "estimated" : "left out of the sums"}.</p>}
        </div>
      ) : null}
    </div>
  );
}

const WARRANTY_PAYERS = (["SELLER", "BUYER", "SPLIT"] as const).map((payer) => ({ label: payerWords("warranty", payer), value: payer }));

export function WarrantyEditor({ errors, hint, onTerms, terms }: EditProps) {
  const plan = terms.warranty ?? { ...paidBy(null), company: "", extras: "", maximumCents: null, note: "" };
  const change = (next: Partial<typeof plan>) => onTerms({ ...terms, warranty: { ...plan, ...next } });
  return (
    <div className={styles.edit}>
      <p className="soft">{hint}</p>
      <div className={styles.payers}>
        <Field error={errors?.payer} group hideLabel label="Who pays" name="warranty-payer">
          <Segments onValue={(payer) => change(withPayer(plan, payer as LoiPayer))} options={WARRANTY_PAYERS} value={plan.payer ?? ""} />
        </Field>
      </div>
      {terms.warranty ? (
        <div className={styles.pair}>
          {/* Older letters can have shares of their own, which nobody could change here. */}
          <TypedField
            error={errors?.maximumCents} kind={MONEY} label="The most it may cost" name="warranty" onValue={(maximumCents) => change({ buyerCents: null, maximumCents, sellerCents: null })} placeholder="600" value={plan.maximumCents}
          />
          <TextField label="Company" max={160} name="warranty-company" onText={(company) => change({ company })} optional value={plan.company} />
          <TextField error={errors?.extras} full label="What else it covers" max={LOI_LONGEST.extras} name="warranty-extras" onText={(extras) => change({ extras })} optional placeholder="Pool and roof" rows={2} value={plan.extras} />
        </div>
      ) : null}
    </div>
  );
}

export function AgentFeeEditor({ about: { role }, errors, onTerms, terms }: EditProps) {
  const fee = terms.agentFee ?? { amount: null, payer: null };
  const change = (next: Partial<typeof fee>) => onTerms({ ...terms, agentFee: { ...fee, ...next } });
  return (
    <div className={styles.edit}>
      <div className={styles.short}>
        <TypedField
          error={errors?.amount} kind={COMMISSION} label={role === "BUYER" ? "Your agent's commission" : "Commission"} name="agentFee" onValue={(amount) => change({ amount })} placeholder="2.5% or 25,000"
          says={fee.amount && terms.price && "bps" in fee.amount ? dollars(amountAt(fee.amount, terms.price)) : undefined} value={fee.amount}
        />
      </div>
      <Field error={errors?.payer} group hideLabel label="Who pays the agent" name="agentFee-payer">
        <Segments onValue={(payer) => change({ payer: payer as "BUYER" | "SELLER" })} options={[{ label: "Seller pays", value: "SELLER" }, { label: "Buyer pays", value: "BUYER" }]} value={fee.payer ?? ""} />
      </Field>
    </div>
  );
}
