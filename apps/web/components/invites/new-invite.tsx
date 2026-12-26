import Link from "next/link";
import { areasText, budgetText, wishCounts } from "../../lib/home-text";
import { firstName } from "../../lib/person";
import type { SessionUser } from "../../server/authz";
import type { AwayBuyer, NewInvite } from "../../server/invites/compose";
import { LoggedInAs } from "../guest/logged-in-as";
import { SellerAccessNote } from "../seller-access-note";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { Page } from "../ui/page";
import { ComposeBar } from "./compose-bar";
import { ComposeNotice } from "./compose-notice";
import { NotNow } from "./home-choices";
import { InviteForm } from "./invite-form";
import styles from "./new-invite.module.css";

/** Inviting one buyer: who, to which home, with what words. */
export function NewInviteView({ invite }: { invite: NewInvite }) {
  const { buyer: { id, person, wishes }, homes } = invite;
  const name = firstName(person);
  if (!homes.length) {
    return (
      <ComposeNotice actions={<Link className="button" href={`/seller/properties/new?next=${encodeURIComponent(`/seller/invite/${id}`)}`}>Add your home</Link>} icon="home" title={`Which home is for ${name}?`}>
        Add your home first. Once we&apos;ve checked that it&apos;s yours to sell, you can invite {name}.
      </ComposeNotice>
    );
  }
  return (
    <Page width="wide">
      <ComposeBar buyerProfileId={id} name={person.name} />
      <header className={styles.head}>
        <Avatar person={person} size={56} />
        <div>
          <h1>Invite {name}</h1>
          <Counts className="soft" parts={[budgetText(wishes), ...wishCounts(wishes), areasText(wishes.areas)]} />
        </div>
      </header>
      {homes.some(({ free }) => free) ? <InviteForm invite={invite} /> : (
        <div className="stack">
          <p>{homes.length === 1 ? `Your home can't be offered to ${name} right now.` : `None of your homes can be offered to ${name} right now.`}</p>
          <NotNow buyerId={id} homes={homes} name={name} />
        </div>
      )}
    </Page>
  );
}

/** Their own account comes first. */
export function NotYet({ seller }: { seller: SessionUser }) {
  return (
    <ComposeNotice
      actions={<Link className="button secondary" href="/seller/properties">Open your homes</Link>}
      icon="lock"
      note={<div className={styles.note}><SellerAccessNote user={seller} /></div>}
      title="You can't invite buyers right now"
    />
  );
}

/** Still in contact with this seller, but not looking for more. */
export function BuyerAway({ buyer: { conversationId, person } }: { buyer: AwayBuyer }) {
  const name = firstName(person);
  return (
    <ComposeNotice actions={conversationId ? <Link className="button" href={`/messages/${conversationId}`}>Open chat</Link> : null} icon="clock" title={`${name} isn't looking right now`}>
      You can&apos;t send a new invite. {conversationId ? "What is open between you stays open." : `${name} may come back later.`}
    </ComposeNotice>
  );
}

/** The one answer for everybody who takes no invites from this seller, whatever the reason: nobody learns that they were blocked. */
export function BuyerGone() {
  return (
    <ComposeNotice actions={<Link className="button" href="/">Find other buyers</Link>} icon="search" note={<LoggedInAs />} title="This buyer isn't taking invites">
      They may have stopped looking. Nothing was sent.
    </ComposeNotice>
  );
}
