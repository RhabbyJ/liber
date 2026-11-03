"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { BuyerInviteResponseState } from "../lib/buyer-invite-response";
import { buyerInvitePropertyHref, type InviteView } from "../lib/invite-status";
import { formatMoney } from "../lib/format";
import { relativeTime } from "../lib/notification-format";
import { BuyerInviteResponses } from "./buyer-invite-responses";
import { Icon } from "./icon";
import { PropertyCoverPhoto } from "./property-cover-photo";

export function BuyerInviteCard({ invite, actionId, action }: {
  invite: InviteView;
  actionId: string;
  action: (state: BuyerInviteResponseState, formData: FormData) => Promise<BuyerInviteResponseState>;
}) {
  const awaitingReply = invite.status === "Sent" || invite.status === "Viewed";
  const closed = !awaitingReply && invite.status !== "Accepted";
  const verified = invite.propertyStatus === "Ownership verified";
  const statusLabel = awaitingReply ? "Awaiting your reply" : invite.status === "Accepted" ? "Conversation started" : invite.status;
  const statusTone = awaitingReply ? "pending" : invite.status === "Accepted" ? "active" : "";
  const facts = [...new Set([invite.propertyCondition, ...(invite.propertyFeatures ?? [])].filter((value): value is string => Boolean(value?.trim())))];
  const photoCount = invite.imageIds?.length ?? 0;
  const detailsHref = buyerInvitePropertyHref(invite);
  const listingFacts = [
    invite.propertyBedrooms ? `${invite.propertyBedrooms} bds` : null,
    invite.propertyBathrooms ? `${invite.propertyBathrooms} ba` : null,
    invite.propertySquareFeet ? `${invite.propertySquareFeet.toLocaleString("en-US")} sqft` : null,
  ].filter((fact): fact is string => Boolean(fact));
  const deadline = invite.expiresAt && !Number.isNaN(Date.parse(invite.expiresAt))
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles", timeZoneName: "short" }).format(new Date(invite.expiresAt))
    : null;

  const media: ReactNode = (
    <>
      <PropertyCoverPhoto className="listing-card-art buyer-invite-art" imageId={invite.imageIds?.[0]} propertyType={invite.propertyType ?? "HOME"} seed={invite.propertyId} sizes="(max-width: 639px) 100vw, 280px" />
      <div className="listing-card-flags buyer-invite-flags">
        <span className="listing-flag"><Icon name="lock" size={13} />Shared with you</span>
        <span className={`listing-flag${verified ? "" : " pending"}`}>
          <Icon name={verified ? "check-shield" : "info"} size={13} />
          {invite.propertyStatus || "Ownership review pending"}
        </span>
      </div>
      {detailsHref ? (
        <span className="buyer-invite-view-tag">
          <Icon name={photoCount > 1 ? "grid" : "expand"} size={13} />
          {photoCount > 1 ? `${photoCount} photos` : "View details"}
        </span>
      ) : null}
    </>
  );

  return (
    <article className={`buyer-invite-card${closed ? " is-closed" : ""}`} aria-label={`Property invitation for ${invite.property}`}>
      {/* The details link is the keyboard route to the property page; the photo repeats it for pointers. */}
      {detailsHref ? <Link aria-hidden="true" className="buyer-invite-media" href={detailsHref} tabIndex={-1}>{media}</Link> : <div className="buyer-invite-media">{media}</div>}

      <div className="buyer-invite-content">
        <div className="buyer-invite-topline">
          <span className={`status-tag ${statusTone}`}>{statusLabel}</span>
          <span className="buyer-invite-sent">Sent <time dateTime={invite.sentAt} suppressHydrationWarning>{relativeTime(invite.sentAt, new Date()) || invite.sentAtDate}</time></span>
        </div>
        {invite.propertyPrice ? <p className="buyer-invite-price">{formatMoney(invite.propertyPrice)}</p> : null}
        {listingFacts.length ? <p className="buyer-invite-stats">{listingFacts.join(" | ")}</p> : null}
        <h2 className={`buyer-invite-title${invite.propertyPrice ? " is-address" : ""}`}>{invite.property}</h2>
        {facts.length ? (
          <ul aria-label="Property condition and features" className="buyer-invite-facts">
            {facts.map((fact) => <li key={fact}>{fact}</li>)}
          </ul>
        ) : null}

        {invite.propertyNote ? (
          <blockquote className="buyer-invite-note">
            <span>From the seller</span>
            <p>{invite.propertyNote}</p>
          </blockquote>
        ) : null}

        {detailsHref ? (
          <Link className="buyer-invite-details-link" href={detailsHref}>
            View property details{photoCount > 1 ? ` and all ${photoCount} photos` : ""}<Icon name="chevron-right" size={16} />
          </Link>
        ) : null}

        <div className="buyer-invite-message">
          <span aria-hidden="true" className="buyer-invite-sender"><Icon name="user" size={16} /></span>
          <p>{invite.message}</p>
        </div>

        {awaitingReply ? <p className="buyer-invite-deadline"><Icon name="calendar" size={16} />Reply within 48 hours{deadline ? ` · by ${deadline}` : ""}</p> : null}

        <BuyerInviteResponses action={action} actionId={actionId} invite={invite} />
      </div>
    </article>
  );
}
