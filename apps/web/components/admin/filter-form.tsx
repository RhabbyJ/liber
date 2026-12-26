"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition, type ReactNode } from "react";
import { Icon } from "../icon";
import styles from "./filter-form.module.css";
import { listPlace, startWay } from "./way";

type Control = HTMLInputElement | HTMLSelectElement;
const controlsOf = (form: HTMLFormElement) => [...form.elements].filter((one): one is Control => (one instanceof HTMLInputElement || one instanceof HTMLSelectElement) && Boolean(one.name));
/** What a control stands for in the address. A name can stand for an account, until somebody types another one. */
const meantBy = (control: Control) => (control instanceof HTMLInputElement && control.dataset.means && control.value === control.defaultValue ? control.dataset.means : control.value.trim());

/** Filters above a list. The list follows while one types or chooses; before the scripts have loaded, Enter does the same. */
export function FilterForm({ children, path }: { children: ReactNode; path: "/admin/history" | "/admin/people" }) {
  const router = useRouter();
  const address = useSearchParams();
  const [pending, startLoading] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What this form asked for last. */
  const asked = useRef<string>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Somebody came here by a link while the form was standing: it shows what the address says.
  useEffect(() => {
    const controls = controlsOf(form.current!);
    const query = new URLSearchParams(controls.flatMap(({ name }) => (address.get(name) ? [[name, address.get(name)!]] : []))).toString();
    if (asked.current !== undefined && asked.current !== query) for (const control of controls) control.value = control instanceof HTMLInputElement ? control.defaultValue : address.get(control.name) ?? "";
    asked.current = query;
    startWay(listPlace(path, address));
  }, [address, path]);

  function apply() {
    clearTimeout(timer.current);
    const query = new URLSearchParams(controlsOf(form.current!).flatMap((control) => (meantBy(control) ? [[control.name, meantBy(control)]] : []))).toString();
    if (query === asked.current) return;
    asked.current = query;
    startLoading(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
  }

  return (
    <form
      action={path}
      className={styles.filters}
      data-loading={pending ? "" : undefined}
      method="get"
      onInput={({ target }) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(apply, target instanceof HTMLSelectElement ? 0 : 250);
      }}
      onSubmit={(event) => { event.preventDefault(); apply(); }}
      ref={form}
      role="search"
    >
      {children}
    </form>
  );
}

export function FilterSearch({ label, means, name, value }: {
  label: string;
  /** What the address says when it is not what the box shows. */
  means?: string;
  name: string;
  value: string;
}) {
  return (
    <div className={styles.search}>
      <Icon name="search" size={20} />
      <input aria-label={label} autoComplete="off" className="input" data-means={means} defaultValue={value} enterKeyHint="search" maxLength={100} name={name} placeholder={label} type="search" />
    </div>
  );
}

/** `every` is the choice that leaves nothing out. */
export function FilterChoice({ every, label, name, options, value }: { every: string; label: string; name: string; options: readonly { label: string; value: string }[]; value: string }) {
  return (
    <select aria-label={label} className="input" defaultValue={value} name={name}>
      <option value="">{every}</option>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}
