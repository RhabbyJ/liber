import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AtAnchor } from "../../../../../components/guest/at-anchor";
import { BringBack } from "../../../../../components/homes/bring-back";
import { ChangeAddress } from "../../../../../components/homes/address-dialog";
import { Description } from "../../../../../components/homes/description";
import { Details } from "../../../../../components/homes/details";
import { HomeMenu } from "../../../../../components/homes/home-menu";
import styles from "../../../../../components/homes/home-page.module.css";
import { NextStepBar } from "../../../../../components/homes/next-step";
import { Ownership } from "../../../../../components/homes/ownership";
import { Photos } from "../../../../../components/homes/photos";
import { Price } from "../../../../../components/homes/price";
import { Progress } from "../../../../../components/homes/progress";
import { AskBeforeLeaving, LiveWhenSaved } from "../../../../../components/homes/unsaved";
import { InvitedHome } from "../../../../../components/invites/invited-home";
import { SellerAccessNote } from "../../../../../components/seller-access-note";
import { Alert } from "../../../../../components/ui/feedback";
import { Page } from "../../../../../components/ui/page";
import { placeText } from "../../../../../lib/home-text";
import { nextStep } from "../../../../../lib/property-steps";
import { safeInternalPath } from "../../../../../lib/redirect";
import { homePage } from "../../../../../server/homes/page";
import { fitsByPrice } from "../../../../../server/search/matches";
import { requireSessionRole } from "../../../../../server/session";
import { reviewTime } from "../../../../../server/verification/review-time";

type Route = PageProps<"/seller/properties/[propertyId]/edit">;

const load = cache(async (propertyId: string) => {
  const user = await requireSessionRole("SELLER", `/seller/properties/${encodeURIComponent(propertyId)}/edit`);
  const home = await homePage(user, propertyId);
  // Asked last and not waited for: there are only two connections to the database, and the page itself needs them first.
  return home && { ...home, demand: fitsByPrice(user, propertyId), user };
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  return { title: (await load((await params).propertyId))?.facts.name ?? "Home" };
}

export default async function EditHomePage({ params, searchParams }: Route) {
  const [{ propertyId }, { next }] = await Promise.all([params, searchParams]);
  const home = await load(propertyId);
  if (!home) notFound();
  const { access, address, buyers, demand, facts, fromRecords, missing, ownership, idCheck, photos, results, status, talks, testing, user, version, watched } = home;
  const target = { homeId: facts.id, version };
  // Somebody who was about to invite a buyer finds the way back to them.
  const from = safeInternalPath(next);
  const buyer = /^\/(buyers|seller\/invite)\//.test(from);
  const back = from ? { href: from, label: buyer ? "Back to the buyer" : "Back" } : { href: "/seller/properties", label: "Your homes" };

  // Whoever is on hold can look, and nothing else.
  if (status.kind === "ARCHIVED" || access === "SUSPENDED") {
    return (
      <Page back={back} width="wide">
        <div className="stack">
          {access === "SUSPENDED" ? <SellerAccessNote user={user} />
            : <Alert action={<BringBack className="button secondary sm" homeId={facts.id} sold={status.kind === "ARCHIVED" && status.sold} />}>{status.kind === "ARCHIVED" && status.sold ? "This home is sold." : "This home is archived."}</Alert>}
          <InvitedHome heading="h1" home={facts} verified={ownership.review === "APPROVED"} />
        </div>
      </Page>
    );
  }

  const hasAddress = facts.address !== null;
  const search = access === "APPROVED";
  const step = buyer && status.kind === "READY" && search ? { href: from, label: "Back to the buyer" } : nextStep({ agreed: talks?.agreed, asks: talks?.asks, homeId: facts.id, missing, search, status, yourTurn: talks?.yourTurn });
  const time = status.kind === "IN_REVIEW" ? await reviewTime("HOME").catch(() => null) : null;
  return (
    <AskBeforeLeaving>
      <LiveWhenSaved asOf={new Date().toISOString()} />
      <AtAnchor />
      <Page
        actions={<><Link className="button secondary" href={`/seller/properties/${facts.id}`}>Preview as a buyer</Link><HomeMenu name={facts.name} onPage target={target} /></>}
        back={back}
        description={hasAddress ? <><span className={styles.place}>{placeText(facts)}</span><ChangeAddress address={address} className={`link alone ${styles.change}`} target={target} /></> : null}
        title={facts.name}
        width="wide"
      >
        {access === "REJECTED" ? <div className={styles.note}><SellerAccessNote user={user} /></div> : null}
        <div className={styles.columns}>
          <aside className={styles.rail}><Progress access={access} buyers={buyers} facts={facts} missing={missing} results={results} status={status} step={step} talks={talks} watched={watched} /></aside>
          <div className={styles.parts}>
            <Details address={address} facts={facts} fromRecords={fromRecords} target={target} />
            <Price buyers={buyers} demand={search && hasAddress ? demand : null} later={!search && hasAddress} price={facts.price} shared={Boolean(talks)} target={target} />
            <Photos home={{ id: facts.id, type: facts.type }} saved={photos} target={target} />
            <Description description={facts.description} target={target} />
            <Ownership hasAddress={hasAddress} idCheck={idCheck} ownership={ownership} status={status} talks={talks} target={target} testing={testing} time={time} />
          </div>
        </div>
        {step ? <NextStepBar step={step} /> : null}
      </Page>
    </AskBeforeLeaving>
  );
}
