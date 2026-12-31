import Link from "next/link";
import { missingSide, type SessionUser, type Side } from "../../server/authz";
import { checkPrice } from "../../server/identity/price";
import { AddSide } from "../account/add-side";
import { LoggedInAs } from "./logged-in-as";
import { MessagePage } from "./message-page";

/**
 * Instead of a page of the `side` that this account is not for, whatever its address. Whoever is here for the other one can add it.
 * It asks the database nothing: Next.js renders app/not-found.tsx along with every page.
 */
export function OtherSide({ side, user }: { side: Side; user: SessionUser }) {
  const sells = side === "SELLER";
  const canAdd = missingSide(user) === side;
  const price = checkPrice();
  return (
    <MessagePage
      action={(
        <div className="cluster">
          {canAdd ? <AddSide className="button" costs={price ? `The ID check costs ${price}, unless you've had it or it comes with your plan.` : ""} side={side} /> : null}
          <Link className={`button${canAdd ? " secondary" : ""}`} href="/">Go to the map</Link>
        </div>
      )}
      title={sells ? "This page is for sellers" : "This page is for buyers"}
    >
      {canAdd ? <p>Your account is for {sells ? "buying" : "selling"}.</p> : null}
      <LoggedInAs />
    </MessagePage>
  );
}
