"use client";

import { PROFILE_REPORT_REASONS } from "@liber/validators";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { readTrail } from "../../lib/search-trail";
import type { BlockTarget } from "../../server/blocks/blocks";
import { reportBuyer } from "../../server/buyers/actions";
import type { Marks } from "../../server/search/marks";
import { Icon } from "../icon";
import { BlockButton } from "../people/block-button";
import { Report } from "../people/report";
import { useInOverlay } from "../ui/overlay";
import { Popover } from "../ui/popover";
import { blockedBuyer, markBuyer, useMarks, viewBuyer, visitIsDue } from "./marks";
import { SaveButton } from "./save-button";
import { isList } from "./steps";

/** What somebody can do with a buyer besides inviting them. Being shown is what counts as opening the page. */
export function BuyerActions({ asOf, blockTarget, buyerProfileId: id, desk, marks, name, selling, updatedAt }: {
  /** When the page was read. */
  asOf: string;
  blockTarget: BlockTarget;
  buyerProfileId: string;
  desk: string | null;
  marks: Marks;
  name: string;
  /** An approved seller. An admin who only looks reports nobody. */
  selling: boolean;
  /** Something is new since the last visit: then this one counts in any case. */
  updatedAt: string | null;
}) {
  const router = useRouter();
  const inOverlay = useInOverlay();
  const { hidden, saved } = useMarks(id, marks);
  const [isReporting, setReporting] = useState(false);
  const leave = () => {
    blockedBuyer(id);
    if (inOverlay) router.back(); else router.replace(readTrail(id, isList)?.href ?? "/");
  };

  // Not while the page only waits in a tab in the background, or was loaded ahead.
  const seen = useEffectEvent(() => { if (document.visibilityState === "visible") viewBuyer(id, { asOf, updatedAt }); });
  // Also while it stays open.
  const again = visitIsDue(marks.viewedAt, asOf) ? asOf : updatedAt;
  useEffect(() => {
    const onVisible = () => seen();
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [again, id]);

  return (
    <>
      <SaveButton buyerProfileId={id} name={name} {...marks} words />
      <Popover
        align="end"
        className="menu"
        label={`More about ${name}`}
        role="menu"
        trigger={(props) => <button {...props} aria-label="More" className="icon-button"><Icon name="more" /></button>}
      >
        {(close) => (
          <>
            <button
              className="menu-item"
              onClick={() => {
                close();
                markBuyer({ hidden, id, name, saved }, hidden ? "NONE" : "HIDDEN");
              }}
              role="menuitem"
              type="button"
            >
              <Icon name={hidden ? "eye" : "eye-off"} size={20} />{hidden ? "Show in my results again" : "Hide from my results"}
            </button>
            {selling ? (
              <button className="menu-item" onClick={() => { close(); setReporting(true); }} role="menuitem" type="button"><Icon name="flag" size={20} />Report</button>
            ) : null}
            <BlockButton className="menu-item" name={name} onBlocked={leave} target={blockTarget}><Icon name="lock" size={20} />Block</BlockButton>
            {desk ? <Link className="menu-item" href={desk} prefetch={false} role="menuitem"><Icon name="shield" size={20} />Open at the desk</Link> : null}
          </>
        )}
      </Popover>
      <Report
        action={reportBuyer} fields={{ buyerProfileId: id }} name={name} onClose={() => setReporting(false)} onDone={({ data }) => { if (data?.blocked) leave(); }} open={isReporting}
        question="What is wrong?" reads="We read it and what this page says now." reasons={PROFILE_REPORT_REASONS} title={`Report ${name}`}
      />
    </>
  );
}
