import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Fragment } from "react";
import { BeforeList } from "../../../../components/admin/before-list";
import { CaseBar } from "../../../../components/admin/case-bar";
import { CaseHead } from "../../../../components/admin/case-head";
import { DecidingProvider } from "../../../../components/admin/deciding";
import { ToDecision } from "../../../../components/admin/decision-bar";
import { KeepFresh } from "../../../../components/admin/keep-fresh";
import { PaperView } from "../../../../components/admin/paper-view";
import { Papers } from "../../../../components/admin/papers";
import { PersonLine } from "../../../../components/admin/person-line";
import { PressButton } from "../../../../components/admin/press-button";
import { Gallery } from "../../../../components/home/gallery";
import { HomePhotoView } from "../../../../components/home/photo";
import { ConfirmButton } from "../../../../components/ui/confirm-button";
import { Counts, FactList } from "../../../../components/ui/fact-list";
import { Alert } from "../../../../components/ui/feedback";
import { Page } from "../../../../components/ui/page";
import { Ago } from "../../../../components/ui/time";
import { countOf, date } from "../../../../lib/format";
import { featureNames, homeCounts, homeFactList, priceText, TEST_HOME } from "../../../../lib/home-text";
import { firstName } from "../../../../lib/person";
import { approveTestHome, endTestHome } from "../../../../server/admin/actions";
import { openedFrom, waitingTotal } from "../../../../server/admin/waiting";
import { requireSessionRole } from "../../../../server/session";
import { testingMode } from "../../../../server/testing-mode";
import { homeCase, type HomeCase } from "../../../../server/verification/home-case";
import { HomeDecision } from "./decision";
import styles from "./home.module.css";

const DECIDED: Record<HomeCase["decisions"][number]["what"], string> = {
  APPROVED: "Verified", REJECTED: "Rejected", REOPENED: "Approval taken back for another look", TAKEN_BACK: "Approval taken back",
};

type Route = PageProps<"/admin/homes/[propertyId]">;
const hrefOf = (propertyId: string) => `/admin/homes/${encodeURIComponent(propertyId)}`;
/** Read once for the title and the page. */
const read = cache(async (propertyId: string) => {
  const me = await requireSessionRole("ADMIN", hrefOf(propertyId));
  const found = await homeCase(propertyId, me.id);
  if (!found) notFound();
  return { found, me };
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  return { title: (await read((await params).propertyId)).found.address };
}

/** Whose home is it? Both papers beside each other, with what each of them has to show. */
export default async function HomeCasePage({ params, searchParams }: Route) {
  const { propertyId } = await params;
  const { found, me } = await read(propertyId);
  const href = hrefOf(propertyId);
  const [frame, waiting] = await Promise.all([openedFrom((await searchParams).show, href, me.id), waitingTotal(me.id)]);
  const { address, attestedAt, checked, decisions, home, owner, papers, recorded, rival, seen, status } = found;
  const features = featureNames(home.features);
  const needs = [...papers.photoId ? [{ id: papers.photoId.id, name: "photo ID" }] : [], ...papers.address ? [{ id: papers.address.id, name: "tax bill or deed" }] : []];

  return (
    <Page width="wide">
      <DecidingProvider key={href} needs={needs}>
        <CaseBar back={{ href: owner.href, label: owner.name }} frame={frame} here={{ href, label: home.name }} />
        <KeepFresh waiting={waiting} />
        <CaseHead
          picture={home.photos.length ? <span className={styles.photo}><HomePhotoView home={home} photo={home.photos[0]} sizes="96px" /></span> : null}
          side={<PersonLine known={owner.known} person={owner}>Joined {date(owner.since)}, {countOf(owner.homes, "home")}</PersonLine>}
          title={address}
        >
          <Counts className="soft" parts={[priceText(home), ...homeCounts(home)]} />
        </CaseHead>
        {rival && status !== "APPROVED" ? (
          <div className={styles.notices}>
            <Alert action={<Link className="link" href={rival.href}>See that home</Link>} tone="bad">
              {rival.verified ? `This address is already verified for ${rival.owner}.` : `${rival.owner} has sent papers for this address too.`}
            </Alert>
          </div>
        ) : null}
        {status === "PENDING" || recorded || checked ? (
          <div className={styles.notices}>
            {recorded ? (
              <Alert tone={recorded.matches ? "good" : "wait"}>
                County records name {recorded.matches ? "the same owner" : "another owner"}: <strong>{recorded.owner}</strong>.{recorded.matches ? "" : " It can be a trust, a company, a spouse or a sale that isn't recorded yet. It can also be a tenant who sends their own papers."}
              </Alert>
            ) : <Alert tone="wait">We don&apos;t know the owner in county records, so the paper has to show it by itself.</Alert>}
            {checked ? <Alert tone="good">Stripe checked an ID with the name <strong>{checked.name}</strong>, <Ago at={checked.at} sentence />.</Alert> : null}
          </div>
        ) : null}
        <ToDecision />
        {needs.length || status === "PENDING" ? (
          <Papers count={papers.photoId || !checked ? 2 : 1} shut={status !== "PENDING"}>
            <div className={styles.papers}>
              {papers.photoId || !checked ? <PaperView letter="1" paper={papers.photoId} title="Photo ID">Should show <strong>{owner.name}</strong> and still be valid.</PaperView> : null}
              <PaperView letter="2" paper={papers.address} title="Tax bill or deed">Should name <strong>{owner.name}</strong> as the owner of <strong>{address}</strong>, and be recent. If it names a trust or a company, a second page has to name {firstName(owner)}.</PaperView>
            </div>
          </Papers>
        ) : null}
        <div className={`split ${styles.about}`}>
          <section className="section">
            <h2>The home</h2>
            {home.photos.length ? <Gallery home={home} /> : <p className="soft">No photos yet.</p>}
            <FactList facts={homeFactList(home)} />
            {features.length ? <p><strong>Features:</strong> {features.join(", ")}</p> : null}
            {home.description ? <p className={styles.words}>{home.description}</p> : null}
          </section>
          <div>
            <section className="section">
              <h2>What happened</h2>
              {decisions.length || attestedAt ? (
                <BeforeList
                  list={[
                    ...decisions.map(({ at, by, forOldAddress, id, papers: then, reason, what }) => ({
                      id, note: reason, what: <><strong>{DECIDED[what]}{forOldAddress ? " (old address)" : ""}</strong>{by ? ` by ${by}` : " with county records and a checked ID"}, <Ago at={at} className="meta" sentence />{then.map((paper) => (
                        <Fragment key={paper.id}> · <a className="link" href={`/api/documents/${paper.id}`} rel="noreferrer" target="_blank">{paper.label} of then</a></Fragment>
                      ))}</>,
                    })),
                    ...attestedAt ? [{ id: "attested", what: <><strong>Confirmed as theirs to sell</strong> by {owner.name}, <Ago at={attestedAt} className="meta" sentence /></> }] : [],
                  ]}
                />
              ) : <p className="soft">Nothing yet.</p>}
            </section>
            {testingMode() ? <TestHome found={found} /> : null}
          </div>
        </div>
        <HomeDecision fields={{ propertyId, seen, ...frame ? { show: frame.list } : {} }} home={found} />
      </DecidingProvider>
    </Page>
  );
}

/** Only while the team tests: a home can be opened for invites without anybody checking whose it is. */
function TestHome({ found: { archived, attestedAt, home, status } }: { found: HomeCase }) {
  if (archived || status === "APPROVED") return null;
  return (
    <section className="section">
      <h2>Testing</h2>
      {home.isTest ? (
        <>
          <p>{TEST_HOME}.</p>
          <ConfirmButton action={endTestHome} confirm="End" fields={{ propertyId: home.id }} label="End test home" title="End this test home">
            <p>Its invites and chats are on hold until the home is really verified.</p>
          </ConfirmButton>
        </>
      ) : (
        <>
          <p className="soft">Test approval, ownership not verified. Only while testing mode is on.</p>
          {attestedAt ? <PressButton action={approveTestHome} className="button secondary" fields={{ propertyId: home.id }}>Open as a test home</PressButton> : <p className="soft">The seller has to confirm first that this home is theirs to sell.</p>}
        </>
      )}
    </section>
  );
}
