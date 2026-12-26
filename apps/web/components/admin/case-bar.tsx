"use client";

import Link from "next/link";
import type { CaseFrame } from "../../server/admin/waiting";
import { Icon } from "../icon";
import { DetailBar } from "../ui/overlay";
import styles from "./case-bar.module.css";
import { Keys } from "./keys";
import { useWayBack, type Place } from "./way";

/** Above a case: the way back, and when it was opened from the desk, where it stands in the list and on to the others without deciding. */
export function CaseBar({ back, frame, here }: {
  /** Where a case belongs that somebody came straight to. */
  back?: Place;
  frame: CaseFrame | null;
  here: Place;
}) {
  const desk = { href: frame && frame.list !== "all" ? `/admin?show=${frame.list}` : "/admin", label: "Desk" };
  const way = useWayBack(frame ? { ...here, href: `${here.href}?show=${frame.list}` } : here, frame ? desk : undefined);
  return (
    <DetailBar
      actions={(
        <>
          <Keys />
          {frame && (frame.next || frame.previous) ? (
            <>
              <Step href={frame.previous} icon="chevron-left" label="Previous" letter="P" />
              {frame.at ? <span className={`meta ${styles.at}`}>{frame.at} of {frame.of}</span> : null}
              <Step href={frame.next} icon="chevron-right" label="Next" letter="N" />
            </>
          ) : null}
        </>
      )}
      back={way ?? back ?? desk}
    />
  );
}

/** Where there is none it keeps its place, so that the other one stays where the hand is. */
function Step({ href, icon, label, letter }: { href: string | null; icon: "chevron-left" | "chevron-right"; label: string; letter: string }) {
  const content = <Icon name={icon} size={20} />;
  return href ? <Link aria-keyshortcuts={letter} aria-label={label} className={`icon-button ${styles.step}`} href={href} title={label}>{content}</Link>
    : <span aria-hidden="true" className={`icon-button ${styles.step}`} data-none="">{content}</span>;
}
