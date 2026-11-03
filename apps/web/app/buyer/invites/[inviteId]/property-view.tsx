import Link from "next/link";
import { BuyerInviteResponses } from "../../../../components/buyer-invite-responses";
import { Icon } from "../../../../components/icon";
import { PropertyPhotoGallery } from "../../../../components/property-photo-gallery";
import { wantChips } from "../../../../lib/buyer-card-view";
import type { BuyerInviteResponseState } from "../../../../lib/buyer-invite-response";
import { formatMoney } from "../../../../lib/format";
import type { BuyerInvitePropertyDTO } from "../../../../lib/marketplace-dtos";
import { relativeTime } from "../../../../lib/notification-format";
import { propertySubtypeLabel } from "../../../../lib/property-types";
import "../invites.css";
import "./property.css";

const inviteDisclaimer = "This is a manual invite only. It is not an offer, escrow instruction, funds custody, or automated transaction.";

/** A received invite's property: photos, facts, the seller's note and message, and the replies. */
export function BuyerInvitePropertyView({ action, actionId, invite }: {
  action: (state: BuyerInviteResponseState, formData: FormData) => Promise<BuyerInviteResponseState>;
  actionId: string;
  invite: BuyerInvitePropertyDTO;
}) {
  const awaitingReply = invite.status === "Sent" || invite.status === "Viewed";
  const statusLabel = awaitingReply ? "Awaiting your reply" : "Conversation started";
  const verified = invite.propertyStatus === "Ownership verified";
  const deadline = awaitingReply && invite.expiresAt && !Number.isNaN(Date.parse(invite.expiresAt))
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles", timeZoneName: "short" }).format(new Date(invite.expiresAt))
    : null;
  const { propertyBathrooms: baths, propertyBedrooms: beds, propertyLotSize: lotSize, propertyPrice: price, propertySquareFeet: squareFeet } = invite;
  const stats = [
    beds ? { label: beds === 1 ? "bd" : "bds", value: String(beds) } : null,
    baths ? { label: "ba", value: String(baths) } : null,
    squareFeet ? { label: "sqft", value: squareFeet.toLocaleString("en-US") } : null,
  ].filter((stat): stat is { label: string; value: string } => Boolean(stat));
  const facts = [
    { label: "Home type", value: propertySubtypeLabel(invite.propertyType) },
    { label: "Bedrooms", value: beds ? String(beds) : null },
    { label: "Bathrooms", value: baths ? String(baths) : null },
    { label: "Living area", value: squareFeet ? `${squareFeet.toLocaleString("en-US")} sqft` : null },
    { label: "Lot size", value: lotSize ? `${lotSize.toLocaleString("en-US")} sqft` : null },
    { label: "Price per sqft", value: price && squareFeet ? formatMoney(Math.round(price / squareFeet)) : null },
    { label: "Condition", value: invite.propertyCondition ?? null },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  const features = wantChips(undefined, invite.propertyFeatures);

  return (
    <div className="hdp shared-property has-mobile-cta">
      <div className="hdp-actionbar">
        <Link className="hdp-back" href="/buyer/invites">
          <Icon name="chevron-left" size={20} />
          Received invites
        </Link>
        <div className="hdp-actionbar-meta">
          <span className="hdp-private-note">
            <Icon name="lock" size={14} />
            Shared with you<span className="hdp-private-extra"> · not publicly listed</span>
          </span>
        </div>
      </div>

      <div className="shared-property-gallery">
        <PropertyPhotoGallery photos={invite.photos} propertyType={invite.propertyType ?? "HOME"} seed={invite.propertyId} title={invite.propertyAddress} />
      </div>

      <div className="hdp-layout">
        <article className="hdp-main">
          <header className="shared-property-summary">
            <div className="shared-property-flags">
              <span className={`listing-flag${verified ? "" : " pending"}`}>
                <Icon name={verified ? "check-shield" : "info"} size={13} />
                {invite.propertyStatus || "Ownership review pending"}
              </span>
            </div>
            {price ? <p className="hdp-price">{formatMoney(price)}</p> : null}
            {stats.length ? (
              <ul aria-label="Size" className="shared-property-stats">
                {stats.map((stat) => <li key={stat.label}><strong>{stat.value}</strong> {stat.label}</li>)}
              </ul>
            ) : null}
            <h1 className="shared-property-address">{invite.propertyAddress}</h1>
            {invite.propertyLocation ? <p className="shared-property-location">{invite.propertyLocation}</p> : null}
          </header>

          {invite.propertyNote ? (
            <section className="hdp-section" aria-labelledby="shared-property-about">
              <h2 id="shared-property-about">About this home</h2>
              <p className="hdp-bio shared-property-description">{invite.propertyNote}</p>
            </section>
          ) : null}

          <section className="hdp-section" aria-labelledby="shared-property-facts">
            <h2 id="shared-property-facts">Facts and features</h2>
            <dl className="shared-property-facts">
              {facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
            </dl>
            {features.length ? (
              <ul aria-label="Features" className="shared-property-features">
                {features.map((feature) => <li key={feature.label}><Icon name={feature.icon} size={18} />{feature.label}</li>)}
              </ul>
            ) : null}
          </section>

          <section className="hdp-section" aria-labelledby="shared-property-message">
            <h2 id="shared-property-message">The seller’s message</h2>
            <div className="buyer-invite-message">
              <span aria-hidden="true" className="buyer-invite-sender"><Icon name="user" size={16} /></span>
              <p>{invite.message}</p>
            </div>
          </section>
        </article>

        <aside className="hdp-rail" aria-label="Respond to this invite">
          <div className="hdp-cta-card shared-property-cta" id="respond">
            <div className="buyer-invite-topline">
              <span className={`status-tag ${awaitingReply ? "pending" : "active"}`}>{statusLabel}</span>
              <span className="buyer-invite-sent">Sent <time dateTime={invite.sentAt} suppressHydrationWarning>{relativeTime(invite.sentAt, new Date()) || invite.sentAtDate}</time></span>
            </div>
            {deadline ? <p className="buyer-invite-deadline"><Icon name="calendar" size={16} />Reply within 48 hours · by {deadline}</p> : null}
            <BuyerInviteResponses action={action} actionId={actionId} invite={invite} />
            <p className="hdp-cta-note">{inviteDisclaimer}</p>
          </div>
        </aside>
      </div>

      <div className="hdp-mobile-cta">
        <div>
          <strong>{price ? formatMoney(price) : invite.propertyAddress}</strong>
          <small>{statusLabel}</small>
        </div>
        {!awaitingReply && invite.conversationId
          ? <Link className="button primary" href={`/messages/${invite.conversationId}`}><Icon name="message" size={16} />Open chat</Link>
          : <a className="button primary" href="#respond">Respond</a>}
      </div>
    </div>
  );
}
