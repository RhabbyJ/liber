"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { HomeStep } from "../../lib/property-steps";
import { BackLink } from "../ui/back-link";
import { panelOf } from "../ui/panel";
import styles from "./progress.module.css";
import { useUnsaved } from "./unsaved";

const partOf = ({ href }: HomeStep) => href.split("#")[1];

/** Goes to the part of this page, and as far into it as one press can. What is typed in another part is saved on the way. */
function Go({ className, step }: { className: string; step: HomeStep }) {
  const part = partOf(step);
  if (panelOf(step.href)) return <BackLink className={className} href={step.href}>{step.label}</BackLink>;
  if (!part) return <Link className={className} href={step.href}>{step.label}</Link>;
  return (
    <a
      className={className}
      href={`#${part}`}
      onClick={() => {
        for (const form of document.querySelectorAll<HTMLFormElement>(`section[data-typed]:not(#${part}) > form`)) form.requestSubmit();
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

/** The next step beside the page. At that part its own button is the main one, and "Save" while something is typed. */
export function NextStep({ step }: { step: HomeStep }) {
  const { dirty } = useUnsaved();
  const there = useAt(partOf(step));
  return <Go className={`button block${there || dirty ? " secondary" : ""} ${styles.next}`} step={step} />;
}

/** The same at the bottom of a phone, as long as somebody is not at that part anyway. */
export function NextStepBar({ step }: { step: HomeStep }) {
  const { dirty } = useUnsaved();
  const there = useAt(partOf(step));
  return dirty ? null : <div className={`action-bar ${styles.bar}`} data-there={there ? "" : undefined}><Go className="button" step={step} /></div>;
}

/** Whether somebody has this part of the page in front of them. */
function useAt(part?: string) {
  const [at, setAt] = useState<string>();
  useEffect(() => {
    const section = part && document.getElementById(part);
    if (!section) return;
    const watcher = new IntersectionObserver(([entry]) => setAt(entry?.isIntersecting ? part : undefined), { rootMargin: "-20% 0px -25% 0px" });
    watcher.observe(section);
    return () => watcher.disconnect();
  }, [part]);
  return part !== undefined && at === part;
}
