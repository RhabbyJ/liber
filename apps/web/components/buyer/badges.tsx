import type { BuyerBadge, BuyerFacts } from "../../lib/buyer-facts";
import { badgeUntil } from "../../lib/home-text";
import { Icon } from "../icon";
import { badgeName } from "./words";

/** What LiberDoor has checked, one green shield each. Test badges say what they are. `financing`: only where the reader may know how they pay. */
export function Badges({ badges, dates = false, financing }: { badges: BuyerBadge[]; dates?: boolean; financing?: BuyerFacts["financing"] }) {
  if (!badges.length) return null;
  return (
    <span className="cluster">
      {badges.map(({ expiresAt, isTest, type }) => (
        <span className="mark" data-tone={isTest ? "off" : undefined} key={type}>
          <Icon name={isTest ? "check-shield" : "verified"} size={18} />
          {badgeName({ isTest, type }, financing)}
          {dates && expiresAt ? <span className="meta">{badgeUntil(expiresAt)}</span> : null}
        </span>
      ))}
    </span>
  );
}
