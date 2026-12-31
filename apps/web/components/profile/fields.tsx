"use client";

import {
  asksAbout, BIO_MAX, FINANCING, HOME_CONDITIONS, HOME_FEATURES, HOME_TYPES, isAboutPeople, MAX_AREAS, TIMELINES,
  type Financing, type HomeCondition, type HomeFeature, type HomeType, type Timeline,
} from "@liber/validators";
import { useEffect, useRef, useState, type FocusEvent, type Ref } from "react";
import { COUNTY, liesIn } from "../../lib/areas";
import { BATHS, BEDS, chosenArea, lotName, LOTS, missesZero, settlePrices, SIZES, withOwn, YEARS, type BuyerAnswers, type ChosenArea } from "../../lib/buyer-profile";
import { money, number } from "../../lib/format";
import { PRICE_STOPS } from "../../lib/price-stops";
import { useLater } from "../../lib/use-later";
import { AreaCombobox, type AreaBox } from "../area/area-combobox";
import { Icon, type IconName } from "../icon";
import { Chips, Field, Input, NumberInput, Segments, Select, Textarea } from "../ui/form";
import { RangeSlider } from "../ui/slider";
import type { Change } from "./autosave";
import { amountIn, dollarsOf, percentIn, shareOf, shareText } from "./down-payment";
import styles from "./fields.module.css";

type FieldsProps = { answers: BuyerAnswers; onChange: (change: Change) => void; problems: Partial<Record<keyof BuyerAnswers, string>> };

const FULL = `${MAX_AREAS} places is the most. Remove one to add another.`;

/** What stands under a chosen place. "City" says nothing, "Neighborhood in Los Angeles" and "Part of South Bay" do. */
function placeLine(place: ChosenArea, places: ChosenArea[]) {
  const around = places.find(({ slug }) => liesIn(place, slug));
  if (around) return `Part of ${around.slug === COUNTY ? "Los Angeles County" : around.name}`;
  return place.context.includes(" in ") ? place.context : "";
}

/** Up to five places in the order they matter, the main one first. `box` can take what is typed before the page goes on. */
export function PlaceFields({ answers: { areas }, box, onChange, places, problems }: FieldsProps & { box: Ref<AreaBox>; places: ChosenArea[] }) {
  const [full, setFull] = useState(false);
  const [said, setSaid] = useState("");
  /** The button that was just pressed and is gone since: the cross of the place in this row, or "Make main". */
  const [pressed, setPressed] = useState<number | "main" | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const slugs = areas.map(({ slug }) => slug);
  const gone = areas.findIndex(({ closed }) => closed);

  // The keyboard goes on at the next place or at the box, and after "Make main" at the first row.
  useEffect(() => {
    if (pressed === null) return;
    const rows = listRef.current?.querySelectorAll<HTMLElement>(pressed === "main" ? "[data-main]" : "[data-remove]") ?? [];
    const at = pressed === "main" ? 0 : Math.min(pressed, rows.length - 1);
    (rows[at] ?? boxRef.current?.querySelector("input"))?.focus();
  }, [pressed]);

  /** Answers why it cannot be added. */
  function add(place: ChosenArea) {
    if (slugs.includes(place.slug)) return;
    if (areas.length >= MAX_AREAS) return FULL;
    onChange({ areas: [...areas, place] });
    setSaid(`${place.name} added`);
  }
  function makeMain(area: ChosenArea) {
    onChange({ areas: [area, ...areas.filter((one) => one !== area)] });
    setPressed("main");
    setSaid(`${area.name} is your main area`);
  }
  function remove({ name, slug }: ChosenArea) {
    setFull(false);
    onChange({ areas: areas.filter((area) => area.slug !== slug) });
    setSaid(`${name} removed`);
  }

  return (
    <Field error={problems.areas} group hideLabel label="Places" name="areas">
      <div className={styles.places}>
        <div ref={boxRef}>
          <AreaCombobox chosen={slugs} label="Add a city, neighborhood or ZIP code" onPick={(area) => add(chosenArea(area))} ref={box} size="lg" />
        </div>
        <div>
          <div aria-label="Well-known places" className="chips" role="group">
            {places.map((place, index) => (
              <button aria-pressed={slugs.includes(place.slug)} className="chip" data-start={index || gone >= 0 ? undefined : ""} key={place.slug} onClick={() => (slugs.includes(place.slug) ? remove(place) : setFull(Boolean(add(place))))} type="button">
                {place.name}
              </button>
            ))}
          </div>
          {/* Beside what was just pressed: on a phone the end of the list is behind the button. */}
          <div role="status">
            {full && areas.length >= MAX_AREAS ? <p className={`field-error ${styles.full}`}><Icon name="info" size={16} />{FULL}</p> : null}
            <span className="visually-hidden">{said}</span>
          </div>
        </div>
        {areas.length ? (
          <ul aria-label="Your places" className={styles.chosen} ref={listRef}>
            {areas.map((area, index) => {
              const { closed, name, slug } = area;
              const line = closed ? "No longer on LiberDoor" : placeLine(area, areas);
              return (
                <li key={slug}>
                  <div className={styles.place}>
                    <strong>{name}</strong>
                    {line ? <span className="meta" data-closed={closed ? "" : undefined}>{line}</span> : null}
                  </div>
                  {closed || areas.length < 2 ? null : index === 0 ? <span className={styles.main} data-main="" onFocus={() => setPressed(null)} tabIndex={-1}>Main area</span> : (
                    <button className="button ghost sm" onClick={() => makeMain(area)} type="button">
                      Make main<span className="visually-hidden">: {name}</span>
                    </button>
                  )}
                  <button aria-label={`Remove ${name}`} className="icon-button" data-remove="" data-start={index === gone ? "" : undefined} onClick={() => { remove(area); setPressed(index); }} onFocus={() => setPressed(null)} type="button">
                    <Icon name="close" size={20} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Field>
  );
}

const TYPE_ICONS: Record<HomeType, IconName> = { CONDO: "condo", HOME: "home", LAND: "land", MANUFACTURED: "manufactured", TOWNHOUSE: "townhouse" };
const atLeast = (amounts: readonly number[], own: number | null) => [{ label: "Any", value: "" }, ...withOwn(amounts, own).map((amount) => ({ label: `${amount}+`, value: String(amount) }))];

/** What kind of home, and how many rooms. */
export function HomeFields({ answers, onChange, problems }: FieldsProps) {
  const { bathroomsMin, bedroomsMin, homeTypes } = answers;
  return (
    <>
      <Field error={problems.homeTypes} group hideLabel label="Home types" name="homeTypes">
        <div className={styles.types}>
          <div className={styles.tiles}>
            {HOME_TYPES.map(({ label, value }) => (
              <label className={styles.tile} key={value}>
                <input
                  checked={homeTypes.includes(value)}
                  onChange={(event) => onChange({ homeTypes: event.target.checked ? [...homeTypes, value] : homeTypes.filter((type) => type !== value) })}
                  type="checkbox"
                />
                <Icon name={TYPE_ICONS[value]} size={24} />
                {label}
              </label>
            ))}
          </div>
        </div>
      </Field>
      {asksAbout(homeTypes).rooms ? (
        <>
          <Field group label="Bedrooms" name="bedroomsMin">
            <div className={styles.rooms}><Segments block onValue={(value) => onChange({ bedroomsMin: Number(value) || null })} options={atLeast(BEDS, bedroomsMin)} value={String(bedroomsMin ?? "")} /></div>
          </Field>
          <Field group label="Bathrooms" name="bathroomsMin">
            <div className={styles.rooms}><Segments block onValue={(value) => onChange({ bathroomsMin: Number(value) || null })} options={atLeast(BATHS, bathroomsMin)} value={String(bathroomsMin ?? "")} /></div>
          </Field>
        </>
      ) : null}
    </>
  );
}

/** Limits that make sense for the chosen types. */
export function DetailFields({ answers, onChange }: Omit<FieldsProps, "problems">) {
  const { conditions, homeTypes, lotSizeMax, lotSizeMin, squareFeetMax, squareFeetMin, yearBuiltMin } = answers;
  const { lot, rooms } = asksAbout(homeTypes);
  return (
    <>
      {rooms ? (
        <Span amounts={SIZES} label="Size" max={squareFeetMax} min={squareFeetMin} name="squareFeet" onChange={(squareFeetMin, squareFeetMax) => onChange({ squareFeetMax, squareFeetMin })} text={(size) => `${number(size)} sqft`} />
      ) : null}
      {lot ? <Span amounts={LOTS} label="Lot" max={lotSizeMax} min={lotSizeMin} name="lotSize" onChange={(lotSizeMin, lotSizeMax) => onChange({ lotSizeMax, lotSizeMin })} text={lotName} /> : null}
      {rooms ? (
        <>
          <Field label="Year built" name="yearBuiltMin">
            <Select onChange={(event) => onChange({ yearBuiltMin: Number(event.target.value) || null })} value={yearBuiltMin ?? ""}>
              <option value="">Any year</option>
              {withOwn(YEARS, yearBuiltMin).map((year) => <option key={year} value={year}>{year} or newer</option>)}
            </Select>
          </Field>
          <Field group hint="Choose none if it doesn't matter." label="Condition" name="conditions">
            <Chips onValue={(values) => onChange({ conditions: values as HomeCondition[] })} options={[...HOME_CONDITIONS]} value={conditions} />
          </Field>
        </>
      ) : null}
    </>
  );
}

/** From one amount to another. Each list offers only what fits the other. */
function Span({ amounts, label, max, min, name, onChange, text }: {
  amounts: readonly number[];
  label: string;
  max: number | null;
  min: number | null;
  name: string;
  onChange: (min: number | null, max: number | null) => void;
  text: (amount: number) => string;
}) {
  const list = (own: number | null, fits: (amount: number) => boolean) => withOwn(amounts.filter(fits), own).map((amount) => <option key={amount} value={amount}>{text(amount)}</option>);
  return (
    <Field group label={label} name={name}>
      <div className={styles.span}>
        <Select aria-label={`${label}, at least`} onChange={(event) => onChange(Number(event.target.value) || null, max)} value={min ?? ""}>
          <option value="">No min</option>
          {list(min, (amount) => max === null || amount < max)}
        </Select>
        <span aria-hidden="true">to</span>
        <Select aria-label={`${label}, at most`} onChange={(event) => onChange(min, Number(event.target.value) || null)} value={max ?? ""}>
          <option value="">No max</option>
          {list(max, (amount) => min === null || amount > min)}
        </Select>
      </div>
    </Field>
  );
}

const LEVELS = [["Not chosen", ""], ["Nice to have", "Nice"], ["Must have", "Must"]] as const;

/** One list for both: the first press makes it nice to have, the second a must, the third takes it away. */
export function FeatureFields({ answers: { mustHaves, niceToHaves }, onChange }: Omit<FieldsProps, "problems">) {
  const [said, setSaid] = useState("");
  const levelOf = (feature: HomeFeature) => (mustHaves.includes(feature) ? 2 : niceToHaves.includes(feature) ? 1 : 0);
  function press(feature: HomeFeature, label: string) {
    const level = (levelOf(feature) + 1) % 3;
    const others = (features: HomeFeature[]) => features.filter((one) => one !== feature);
    onChange({ mustHaves: level === 2 ? [...others(mustHaves), feature] : others(mustHaves), niceToHaves: level === 1 ? [...others(niceToHaves), feature] : others(niceToHaves) });
    setSaid(`${label}: ${LEVELS[level]![0]}`);
  }
  return (
    <div aria-label="Features" className={styles.features} role="group">
      {HOME_FEATURES.map(({ label, value }) => {
        const [long, short] = LEVELS[levelOf(value)]!;
        return (
          <button aria-label={`${label}: ${long}`} className={styles.feature} data-level={levelOf(value)} key={value} onClick={() => press(value, label)} type="button">
            <span>{label}</span><b>{short}</b>
          </button>
        );
      })}
      <span aria-live="polite" className="visually-hidden">{said}</span>
    </div>
  );
}

/** The budget, how it is paid, and when. */
export function MoneyFields({ answers, onChange, problems }: FieldsProps) {
  const { budgetMax, budgetMin, downPayment, financing, timeline } = answers;
  /** The down payment in percent. When the highest price changes it stays, and the dollars follow. */
  const [share, setShare] = useState(() => shareOf(downPayment, budgetMax));
  /** Asked once somebody has said that they borrow. Then it stays, also while its box is empty for a moment. */
  const [borrows, setBorrows] = useState(downPayment !== null);
  if (!borrows && financing && financing !== "CASH") setBorrows(true);
  /** Said once typing has paused: everybody comes past $95,000 on the way to $950,000. */
  const [paused, setPaused] = useState(budgetMax);
  const pause = useLater(setPaused);
  const meant = paused === budgetMax ? missesZero(answers) : null;
  /** The boxes somebody typed in since both were left last. */
  const typed = useRef(new Set<"budgetMax" | "budgetMin">());
  const setPrices = (prices: Pick<BuyerAnswers, "budgetMax" | "budgetMin">) => onChange({ ...prices, ...(share === null ? {} : { downPayment: dollarsOf(share, prices.budgetMax) }) });

  /** Only once both boxes are left: on the way they may look the wrong way round for a moment, and the price is not all there. */
  function onLeave({ currentTarget, relatedTarget }: FocusEvent) {
    if (currentTarget.contains(relatedTarget)) return;
    const prices = settlePrices({ budgetMax, budgetMin }, typed.current);
    typed.current.clear();
    if (prices.budgetMax !== budgetMax || prices.budgetMin !== budgetMin) setPrices(prices);
    if (share === null) setShare(shareOf(downPayment, prices.budgetMax));
  }

  return (
    <>
      <div onBlur={onLeave}>
        <RangeSlider labels={["Lowest price", "Highest price"]} onValue={([min, max]) => setPrices({ budgetMax: max, budgetMin: min })} stops={PRICE_STOPS} text={money} value={[budgetMin, budgetMax]} />
        <div className={styles.budget}>
          <Field error={problems.budgetMin} label="From" name="budgetMin" optional>
            <NumberInput money onValue={(min) => { typed.current.add("budgetMin"); setPrices({ budgetMax, budgetMin: min || null }); }} placeholder="No min" value={budgetMin} />
          </Field>
          <Field
            error={problems.budgetMax}
            hint={meant && <>Did you mean <button className="link" onClick={() => { setPrices({ budgetMax: meant, budgetMin }); setPaused(meant); }} type="button">{money(meant)}</button>?</>}
            label="Up to"
            name="budgetMax"
          >
            <NumberInput money onValue={(max) => { typed.current.add("budgetMax"); setPrices({ budgetMax: max || null, budgetMin }); pause(max || null, 800); }} value={budgetMax} />
          </Field>
        </div>
      </div>
      <Field group label="How will you pay?" name="financing" optional>
        <Segments block onValue={(value) => onChange({ financing: (value || null) as Financing | null })} optional options={[...FINANCING]} value={financing ?? ""} />
      </Field>
      {!borrows || financing === "CASH" ? null : (
        <Field error={problems.downPayment} group label="Down payment" name="downPayment" optional>
          <DownPayment
            dollars={downPayment}
            onDollars={(dollars) => { setShare(shareOf(dollars, budgetMax)); onChange({ downPayment: dollars }); }}
            onShare={(percent) => { setShare(percent); onChange({ downPayment: dollarsOf(percent, budgetMax) }); }}
            share={share ?? shareOf(downPayment, budgetMax)}
          />
        </Field>
      )}
      <Field label="When do you want to buy?" name="timeline" optional>
        <Select onChange={(event) => onChange({ timeline: (event.target.value || null) as Timeline | null })} value={timeline ?? ""}>
          <option value="">Choose</option>
          {TIMELINES.map(({ label, value }) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </Field>
    </>
  );
}

/** Two boxes for one amount, in dollars and in percent of the highest price. Each follows the other, and takes what belongs into it. */
function DownPayment({ dollars, onDollars, onShare, share }: { dollars: number | null; onDollars: (dollars: number | null) => void; onShare: (share: number | null) => void; share: number | null }) {
  const [typed, setTyped] = useState<string | null>(null);
  /** The box for dollars drops the "%" before it says what it read. */
  const raw = useRef("");
  return (
    <div className={styles.down}>
      <NumberInput
        aria-label="Down payment in dollars"
        money
        onBlur={(event) => { const percent = percentIn(event.currentTarget.value, true); if (percent !== null) onShare(percent); }}
        onInput={(event) => { raw.current = event.currentTarget.value; }}
        onValue={(amount) => { const percent = percentIn(raw.current, false); if (percent === null) onDollars(amount || null); else onShare(percent); }}
        value={dollars}
      />
      <div className="input-group">
        <Input
          aria-label="Down payment in percent of your highest price"
          autoComplete="off"
          inputMode="decimal"
          onBlur={() => setTyped(null)}
          onChange={(event) => {
            const text = event.target.value.replace(/[^\d.,]/g, "");
            const amount = amountIn(text);
            setTyped(text);
            if (amount && amount > 100) onDollars(Math.round(amount));
            else onShare(amount);
          }}
          type="text"
          value={typed ?? (share === null ? "" : shareText(share))}
        />
        <span>%</span>
      </div>
    </div>
  );
}

const EXAMPLE = "For example: Ready to move this spring. A garage matters more to me than a big yard, and I can be flexible about the closing date.";

/** The buyer's own words. */
export function AboutField({ answers: { bio }, hideLabel = false, onChange, problems }: FieldsProps & { hideLabel?: boolean }) {
  return (
    <Field
      error={problems.bio}
      hint={isAboutPeople(bio) ? <span className={styles.leaveOut} role="status">Leave out anything about you and your family. Sellers may not choose by it.</span>
        : "Only about the home and your plans, not about family, age, origin, religion or health."}
      hideLabel={hideLabel}
      label="Your plans"
      name="bio"
      optional
    >
      <Textarea className={`input ${styles.bio}`} data-field="bio" data-focus="" max={BIO_MAX} onChange={(event) => onChange({ bio: event.target.value })} placeholder={EXAMPLE} value={bio} />
    </Field>
  );
}
