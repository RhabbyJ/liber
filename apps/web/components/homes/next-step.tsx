"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { HomeStep } from "../../lib/property-steps";
import { BackLink } from "../ui/back-link";
import { panelOf } from "../ui/panel";
import styles from "./progress.module.css";
import { useUnsaved } from "./unsaved";

type Props = {
  /** Something further down the page is the main thing to do now. */
  quiet?: boolean;
  step: HomeStep;
};

const partOf = ({ href }: HomeStep) => href.split("#")[1];

/** Goes to the part of this page, and as far into it as one press can. */
function Go({ className, step }: { className: string; step: HomeStep }) {
  const part = partOf(step);
  if (panelOf(step.href)) return <BackLink className={className} href={step.href}>{step.label}</BackLink>;
  if (!part) return <Link className={className} href={step.href}>{step.label}</Link>;
  return (
    <a
      className={className}
      href={`#${part}`}
      onClick={() => {
        const box = document.querySelector<HTMLInputElement>(part === "photos" ? "#photos input[type=file]" : `#${part} form input:not([type=hidden], [type=radio])`);
        if (part === "photos") box?.click();
        // After the jump, which takes the focus along.
        else if (part === "price") setTimeout(() => box?.focus({ preventScroll: true }));
      }}
    >
      {step.label}
    </a>
  );
}

/** The next step beside the page. While something is typed, "Save" is the main button instead. */
export function NextStep({ quiet = false, step }: Props) {
  const { dirty } = useUnsaved();
  return <Go className={`button block${quiet || dirty ? " secondary" : ""} ${styles.next}`} step={step} />;
}

/** The same at the bottom of a phone, as long as somebody is not at that part anyway. */
export function NextStepBar({ quiet = false, step }: Props) {
  const { dirty } = useUnsaved();
  const there = useAt(partOf(step));
  return dirty || quiet ? null : <div className={`action-bar ${styles.bar}`} data-there={there ? "" : undefined}><Go className="button" step={step} /></div>;
}

/** Whether this part of the page lies in the middle of the window. */
function useAt(part?: string) {
  const [at, setAt] = useState<string>();
  useEffect(() => {
    const section = part && document.getElementById(part);
    if (!section) return;
    const watcher = new IntersectionObserver(([entry]) => setAt(entry?.isIntersecting ? part : undefined), { rootMargin: "-20% 0px -45% 0px" });
    watcher.observe(section);
    return () => watcher.disconnect();
  }, [part]);
  return part !== undefined && at === part;
}
