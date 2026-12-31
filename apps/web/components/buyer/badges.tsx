import { Fragment, type ReactNode } from "react";
import type { BuyerBadge, BuyerFacts } from "../../lib/buyer-facts";
import { badgeUntil } from "../../lib/home-text";
import { Icon } from "../icon";
import { Explained } from "../ui/explained";
import { badgeName } from "./words";

/** What LiberDoor has checked, one green shield each. Test badges say what they are. `dates`: until when, and more on a press. `financing`: only where the reader may know how they pay. */
export function Badges({ badges, dates = false, financing }: { badges: BuyerBadge[]; dates?: boolean; financing?: BuyerFacts["financing"] }) {
  if (!badges.length) return null;
  return (
    <span className="cluster">
      {badges.map(({ expiresAt, isTest, type }) => (
        <Fragment key={type}>
          {dates ? (
            <Explained label={badgeName({ isTest, type }, financing)} text={<><p>{ABOUT[type][0]}</p><p>{isTest ? "This is a test badge: nobody has checked anything." : ABOUT[type][1]}</p></>}>
              <Mark financing={financing} isTest={isTest} type={type}>{expiresAt ? <span className="meta">{badgeUntil(expiresAt)}</span> : null}</Mark>
            </Explained>
          ) : <Mark financing={financing} isTest={isTest} type={type} />}
        </Fragment>
      ))}
    </span>
  );
}

/** What each of them rests on, and what it does not say. */
const ABOUT: Record<BuyerBadge["type"], [string, string]> = {
  PRE_APPROVED: ["LiberDoor has seen a lender's pre-approval letter in the buyer's name.", "It does not promise a loan or a sale."],
  VERIFIED_FUNDS: ["LiberDoor has seen a statement of the money the buyer wants to bring.", "The money can be spent elsewhere, and it does not promise a sale."],
  VERIFIED_IDENTITY: ["The buyer's name matched a government photo ID.", "Nobody has checked their past or their money for it."],
};

function Mark({ children, financing, isTest, type }: Pick<BuyerBadge, "isTest" | "type"> & { children?: ReactNode; financing?: BuyerFacts["financing"] }) {
  return (
    <span className="mark" data-tone={isTest ? "off" : undefined}>
      <Icon name={isTest ? "check-shield" : "verified"} size={18} />
      {badgeName({ isTest, type }, financing)}
      {children}
    </span>
  );
}
