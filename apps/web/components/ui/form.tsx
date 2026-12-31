"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext, useActionState, useContext, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult, FormAction } from "../../lib/action-result";
import { loginFor } from "../../lib/login-link";
import { number } from "../../lib/format";
import { caretAfterDigits, groupDigits, parseWholeNumber, staysAsTyped } from "../../lib/number-input";
import { useOnline } from "../../lib/online";
import { Icon } from "../icon";
import { PlansLink } from "../plans/plans-link";
import { answerOf, signed } from "./call";
import { Alert } from "./feedback";
import { useSending, useSlow } from "./sending";
import { needsLoading, toast, toastRefusal } from "./toast";
import { Words } from "./words";

type Refused = Extract<ActionResult<never>, { ok: false }>;
/** `at`: the field with the keyboard when the answer came. Focus says nothing there, so its message has to speak for itself. */
type FormState = { at?: string; errors: Record<string, string>; pending: boolean };
const FormContext = createContext<FormState>({ errors: {}, pending: false });

/** What a form answers takes the place of what the last one did. Two of them hide a good part of a phone's screen. */
const ANSWER = "answer";

/**
 * A form for a server action. What was typed stays when the action refuses it, field messages land next to
 * their field, the first wrong field gets focus, and a success message becomes a toast.
 */
export function ActionForm<T>({ action, attempt = false, children, className, fields, hideMessage = false, onAnswer, onRefused, onSuccess, onUnsure, refused: showRefusal, ...form }: {
  action: FormAction<T>;
  /** Somebody tries to get in. Whoever goes to another page has given this try up, and a wrong password must not follow them there. */
  attempt?: boolean;
  children: ReactNode;
  /** Hidden values sent along. */
  fields?: Record<string, number | string>;
  /** When the page shows the refusal itself. */
  hideMessage?: boolean;
  /** At once when it has worked. `onSuccess` waits for the page that comes with the answer. */
  onAnswer?: () => void;
  /** Hears every refusal, also one that never reached the server. For a page that shows it somewhere else. */
  onRefused?: (refusal: Refused) => void;
  onSuccess?: (result: Extract<ActionResult<T>, { ok: true }>) => void;
  /** An answer got lost, so nobody knows whether it has worked. */
  onUnsure?: () => void;
  /** Shows a refusal in another way than the message above the form, or not at all (null). */
  refused?: (refusal: Refused) => ReactNode;
} & Omit<ComponentProps<"form">, "action" | "children" | "onSubmit" | "ref">) {
  // Until the scripts have loaded the browser sends the form by itself, and the page comes back with the answer.
  const [byItself, sendByItself] = useActionState(action, null);
  const [cameAlong] = useState(byItself);
  const [state, setState] = useState(byItself);
  const [changed, setChanged] = useState<string[]>([]);
  const [at, setAt] = useState<string>();
  /** Changed after it was sent, so the answer is not about that. */
  const since = useRef<string[]>([]);
  /** A refusal that nobody can have read yet. */
  const unread = useRef<Refused | null>(null);
  const [pending, startSending] = useSending();
  const isSlow = useSlow(pending);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const told = useRef({ onRefused, onSuccess });
  useEffect(() => { told.current = { onRefused, onSuccess }; });
  useEffect(() => {
    if (!byItself) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an answer that comes with the page is an event, and what follows from it happens once
    setState(byItself);
    if (!byItself.ok) { told.current.onRefused?.(byItself); return; }
    if (byItself.message) toast(byItself.message, byItself.link, ANSWER);
    // When the action is a function of the browser, React sends an early press itself, and the page is still the same one.
    if (byItself !== cameAlong) told.current.onSuccess?.(byItself);
    if (byItself.next) router.replace(byItself.next);
  }, [byItself, cameAlong, router]);

  async function send(data: FormData, isHere: () => boolean) {
    const result = await answerOf(() => action(state, data));
    if (!result.ok && result.code === "UNANSWERED" && !result.offline) onUnsure?.();
    // Whoever went somewhere else in the meantime would think that it worked.
    if (!result.ok && !isHere()) { if (!attempt) toastRefusal(result); return; }
    if (!result.ok && !onRefused && !attempt) unread.current = result;
    setChanged(since.current);
    setAt(document.activeElement?.closest<HTMLElement>("[data-field]")?.dataset.field);
    setState(result);
    if (!result.ok) { onRefused?.(result); return; }
    onAnswer?.();
    // Here and not in an effect: the answer may bring a page on which this form does not exist any more.
    if (result.message) toast(result.message, result.link, ANSWER);
    if (!formRef.current) return;
    return () => {
      told.current.onSuccess?.(result);
      if (result.next) router.push(result.next);
    };
  }

  useEffect(() => {
    if (!state || state.ok) return;
    const wrong = Object.keys(state.errors ?? {});
    const first = Array.from(formRef.current?.querySelectorAll<HTMLElement>("[data-field], [name]") ?? [])
      .find((element) => wrong.includes(element.dataset.field ?? element.getAttribute("name") ?? "") && element.getClientRects().length > 0);
    const control = first?.matches("input, select, textarea, button") ? first : first?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button");
    if (control) control.focus();
    // Nothing to correct in a field. In a long form the message can be far above the button that was pressed.
    else formRef.current?.querySelector("[role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [state]);

  // The answer can bring a page without this form, when the other person was faster for example. Why it did not work is said then, too.
  useEffect(() => {
    const read = setTimeout(() => { unread.current = null; }, 1_000);
    return () => clearTimeout(read);
  }, [state]);
  useEffect(() => () => { if (unread.current) toastRefusal(unread.current); }, []);

  const refused = state && !state.ok ? state : null;
  // What was said about a field is over as soon as it is changed, and the message above goes with the last of them.
  const said = Object.entries(refused?.errors ?? {});
  const errors = Object.fromEntries(said.filter(([name]) => !changed.includes(name)));
  const showsMessage = refused && !hideMessage && (!said.length || Object.keys(errors).length > 0);
  return (
    <form
      {...form}
      action={sendByItself}
      // A dialog or an overlay around it stays open for as long, see isHeld() in way-out.ts.
      aria-busy={pending || undefined}
      className={className}
      data-slow={isSlow ? "" : undefined}
      // The words stand beside a field already: ui.css shows them once.
      data-said={said.some(([, words]) => words === refused?.message) ? "" : undefined}
      onInput={(event) => {
        form.onInput?.(event);
        const target = event.target as HTMLElement;
        const name = target.closest<HTMLElement>("[data-field]")?.dataset.field ?? target.getAttribute("name");
        if (!name) return;
        since.current = [...since.current, name];
        if (name in errors) setChanged((names) => [...names, name]);
      }}
      // Sent by hand instead of through `action`, because React empties a form after its action has run.
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation(); // a dialog's form must not submit the form it was opened from
        if (pending) return;
        since.current = [];
        unread.current = null; // whoever tries again has read why
        const data = signed(new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter));
        startSending((isHere) => send(data, isHere));
      }}
      ref={formRef}
    >
      {Object.entries(fields ?? {}).map(([name, value]) => <input key={name} name={name} type="hidden" value={value} />)}
      <FormContext value={{ at, errors, pending }}>
        {!showsMessage ? null : showRefusal ? showRefusal(refused) : <Refusal refusal={refused} />}
        {children}
      </FormContext>
    </form>
  );
}

/** After a session has ended one logs in beside this page: what was typed or chosen is still here, and can then be sent. `here`: in this tab, where all of it is kept anyway. */
export function LogInLink({ here }: { here?: boolean }) {
  const search = useSearchParams().toString();
  return <a className="link" href={loginFor(`${usePathname()}${search ? `?${search}` : ""}`)} target={here ? undefined : "_blank"}>Log in</a>;
}

/** What helps when this browser is no longer logged in as the person a page was made for, or the page is older than LiberDoor. Nothing for any other reason. */
export function WayOut({ code, here }: { code: string; here?: boolean }) {
  if (code === "SIGNED_OUT") return <LogInLink here={here} />;
  return needsLoading(code) ? <button className="link" onClick={() => location.reload()} type="button">Load page</button> : null;
}

/** Why it did not work, and the way out: `action`, or logging in. "You're offline" goes when the connection is back. */
export function Refusal({ action, refusal }: { action?: ReactNode; refusal: Refused }) {
  const isOnline = useOnline();
  if (refusal.offline && isOnline) return null;
  const way = refusal.code === "SIGNED_OUT" || needsLoading(refusal.code) ? <WayOut code={refusal.code} /> : refusal.code === "PLAN_LIMIT" ? <PlansLink /> : action;
  return <Alert action={way} live tone="bad"><Words text={refusal.message} /></Alert>;
}

/** True while the surrounding form is being sent. */
export function useFormPending() {
  const { pending } = useContext(FormContext);
  return useFormStatus().pending || pending;
}

/** The submit button of the form it stands in: it spins while the form is being sent. With "danger" it is a <DangerButton>. */
export function SubmitButton({ children, className = "button", ...button }: ComponentProps<"button">) {
  const pending = useFormPending();
  const Button = /\bdanger\b/.test(className) ? DangerButton : "button";
  return (
    <Button {...button} aria-disabled={pending || undefined} className={className} data-busy={pending ? "" : undefined} type="submit">
      {children}
    </Button>
  );
}

/**
 * The way out beside a <SubmitButton>: "Cancel", "Keep it". While the form is being sent there is nothing left to cancel, so
 * it rests like the dialog around it. `busy` for something that is sent without an <ActionForm>.
 */
export function LeaveButton({ busy = false, children = "Cancel", className = "button secondary", ...button }: ComponentProps<"button"> & { busy?: boolean }) {
  const pending = useFormPending() || busy;
  const isSlow = useSlow(pending);
  return <button {...button} className={className} disabled={pending && !isSlow} type="button">{children}</button>;
}

/** Ends or takes away something. A press in its first half second was meant for what stood at the same place before, so it does nothing. */
export function DangerButton({ className = "button danger", onClick, type = "button", ...button }: ComponentProps<"button">) {
  const [isEarly, setEarly] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setEarly(false), 500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <button
      {...button}
      className={className}
      data-early={isEarly ? "" : undefined}
      onClick={(event) => { if (isEarly) event.preventDefault(); else onClick?.(event); }}
      type={type}
    />
  );
}

type FieldState = { describedBy?: string; id?: string; invalid?: boolean; name?: string };
const FieldContext = createContext<FieldState>({});

/** Label, control, hint and error as one. The control inside picks up its id, name and state by itself. */
export function Field({ children, error, full = false, group = false, hideLabel = false, hint, label, name, optional = false }: {
  children: ReactNode;
  /** Only when the page checks it itself; errors from the action arrive by `name`. */
  error?: string;
  full?: boolean;
  /** For several controls that answer one question (radios, checkboxes, a min and a max). */
  group?: boolean;
  hideLabel?: boolean;
  hint?: ReactNode;
  label: ReactNode;
  name: string;
  optional?: boolean;
}) {
  const id = useId();
  const form = useContext(FormContext);
  const message = error ?? form.errors[name];
  const describedBy = [hint ? `${id}-hint` : "", message ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const text = <>{label}{optional ? <span className="optional"> (optional)</span> : null}</>;
  const labelClass = hideLabel ? "visually-hidden" : "field-label";
  const inside = (
    <>
      <FieldContext value={{ describedBy, id: group ? undefined : id, invalid: Boolean(message), name }}>{children}</FieldContext>
      {hint ? <p className="field-hint" id={`${id}-hint`}>{hint}</p> : null}
      {message ? <p className="field-error" id={`${id}-error`} role={form.at === name ? "alert" : undefined}><Icon name="info" size={16} />{message}</p> : null}
    </>
  );
  const className = `field${full ? " full" : ""}`;
  return group ? (
    <div aria-describedby={describedBy} aria-labelledby={`${id}-label`} className={className} data-field={name} role="group">
      <span className={labelClass} id={`${id}-label`}>{text}</span>
      {inside}
    </div>
  ) : (
    <div className={className} data-field={name}>
      <label className={labelClass} htmlFor={id}>{text}</label>
      {inside}
    </div>
  );
}

function useControl() {
  const { describedBy, id, invalid, name } = useContext(FieldContext);
  return { "aria-describedby": describedBy, "aria-invalid": invalid || undefined, id, name } as const;
}

export function Input(props: ComponentProps<"input">) {
  return <input className="input" {...useControl()} {...props} />;
}

/** `max`: the most characters, counted the way the server does it. The last hundred are counted down, and too many are said, never cut off. */
export function Textarea({ max = Infinity, onChange, ...props }: ComponentProps<"textarea"> & { max?: number }) {
  const [typed, setTyped] = useState(String(props.defaultValue ?? ""));
  const left = max - [...String(props.value ?? typed).trim()].length;
  return (
    <>
      <textarea className="input" {...useControl()} {...props} onChange={(event) => { setTyped(event.currentTarget.value); onChange?.(event); }} />
      {left < 100 ? <p aria-hidden="true" className="field-count" data-wrong={left < 0 ? "" : undefined}>{left < 0 ? `${number(-left)} too many` : `${left} left`}</p> : null}
      {max < Infinity ? <span aria-live="polite" className="visually-hidden">{left < 0 ? "Too long" : left < 100 ? "Fewer than 100 characters left" : ""}</span> : null}
    </>
  );
}

export function Select(props: ComponentProps<"select">) {
  return <select className="input" {...useControl()} {...props} />;
}

/**
 * Whole numbers with commas while you type, and "850k" or "1.2m" understood. Sends plain digits, and before the scripts
 * have loaded what stands in the box. Controlled with `value` and `onValue`, or left alone with `defaultValue`.
 * `money` puts $ in front.
 */
export function NumberInput({ defaultValue, maxDigits = 9, money = false, onValue, unit, value, ...props }: {
  defaultValue?: number | null;
  maxDigits?: number;
  money?: boolean;
  onValue?: (value: number | null) => void;
  unit?: string;
  value?: number | null;
} & Omit<ComponentProps<"input">, "defaultValue" | "name" | "onChange" | "ref" | "type" | "value">) {
  const control = useControl();
  const [own, setOwn] = useState(() => toDigits(defaultValue));
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** How many digits stand before the caret. After every key, because one that changes nothing would send it to the end. */
  const [caret, setCaret] = useState<{ digits: number } | null>(null);
  const digits = value === undefined ? own : toDigits(value);
  const shown = draft ?? groupDigits(digits);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!caret || !input || document.activeElement !== input) return;
    const position = caretAfterDigits(input.value, caret.digits);
    input.setSelectionRange(position, position);
  }, [caret]);

  function publish(next: string) {
    setOwn(next);
    onValue?.(next === "" ? null : Number(next));
  }

  useEffect(() => {
    const input = inputRef.current!;
    const write = ({ formData }: FormDataEvent) => { if (formData.has(input.name)) formData.set(input.name, parseWholeNumber(input.value, maxDigits)); };
    const { form } = input;
    form?.addEventListener("formdata", write);
    return () => form?.removeEventListener("formdata", write);
  }, [maxDigits]);

  return (
    <div className="input-group">
      {money ? <span aria-hidden="true">$</span> : null}
      <input
        autoComplete="off"
        className="input"
        {...control}
        {...props}
        inputMode="decimal"
        onBlur={(event) => {
          setDraft(null);
          props.onBlur?.(event);
        }}
        onChange={(event) => {
          const { selectionStart, value: typed } = event.currentTarget;
          // At once, not only when the box is left: a hint that appears then would move the button that is just being pressed.
          publish(parseWholeNumber(typed, maxDigits));
          // "850k" and "1.2" stay as typed until the box is left; plain digits are grouped at once.
          if (staysAsTyped(typed, shown, digits)) { setDraft(typed); return; }
          setDraft(null);
          setCaret({ digits: typed.slice(0, selectionStart ?? typed.length).replace(/\D/g, "").length });
        }}
        ref={inputRef}
        type="text"
        value={shown}
      />
      {unit ? <span>{unit}</span> : null}
    </div>
  );
}

function toDigits(value: number | null | undefined) {
  return value === null || value === undefined || !Number.isFinite(value) ? "" : String(Math.round(value));
}

type Option = { disabled?: boolean; label: ReactNode; value: string };

/** One of a few, as joined buttons. Real radios, so arrow keys and forms work. */
export function Segments({ block = false, label, onValue, optional = false, options, value }: {
  block?: boolean;
  /** Only outside a <Field group>. */
  label?: string;
  onValue: (value: string) => void;
  /** Pressing the chosen one again takes the answer back: `onValue("")`. */
  optional?: boolean;
  options: Option[];
  value: string;
}) {
  const { name } = useControl();
  const generated = useId();
  return (
    <div aria-label={label} className={`segments${block ? " block" : ""}`} role="radiogroup">
      {options.map((option) => (
        <label key={option.value}>
          <input
            autoComplete="off" // or the browser puts an old choice back after "reload", and React does not hear of it
            checked={option.value === value}
            disabled={option.disabled}
            name={name ?? generated}
            onChange={() => onValue(option.value)}
            onClick={optional && option.value === value ? () => onValue("") : undefined}
            type="radio"
            value={option.value}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

/** Any number of a few, as separate chips. Real checkboxes that share one name. */
export function Chips({ defaultValue, name: ownName, onValue, options, value }: {
  defaultValue?: string[];
  name?: string;
  onValue?: (value: string[]) => void;
  options: Option[];
  value?: string[];
}) {
  const { name: fieldName } = useControl();
  const [own, setOwn] = useState(defaultValue ?? []);
  const selected = value ?? own;
  return (
    <div className="chips">
      {options.map((option) => (
        <label className="chip" key={option.value}>
          <input
            autoComplete="off"
            checked={selected.includes(option.value)}
            disabled={option.disabled}
            name={ownName ?? fieldName}
            onChange={(event) => {
              const next = event.currentTarget.checked ? [...selected, option.value] : selected.filter((item) => item !== option.value);
              setOwn(next);
              onValue?.(next);
            }}
            type="checkbox"
            value={option.value}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
