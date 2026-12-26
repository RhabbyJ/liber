import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BeforeList } from "../../../../components/admin/before-list";
import { CaseBar } from "../../../../components/admin/case-bar";
import { CaseHead } from "../../../../components/admin/case-head";
import { DecidingProvider } from "../../../../components/admin/deciding";
import { ToDecision } from "../../../../components/admin/decision-bar";
import { KeepFresh } from "../../../../components/admin/keep-fresh";
import { PaperView } from "../../../../components/admin/paper-view";
import { Papers } from "../../../../components/admin/papers";
import { PersonLine } from "../../../../components/admin/person-line";
import { FactList } from "../../../../components/ui/fact-list";
import { Page } from "../../../../components/ui/page";
import { Ago } from "../../../../components/ui/time";
import { date } from "../../../../lib/format";
import { wishList } from "../../../../lib/home-text";
import { firstName } from "../../../../lib/person";
import { openedFrom, waitingTotal } from "../../../../server/admin/waiting";
import { requireSessionRole } from "../../../../server/session";
import { confidentialDocumentAccessEnabled } from "../../../../server/verification/document-access";
import { documentCase, type DocumentCase } from "../../../../server/verification/document-case";
import { DocumentDecision } from "./decision";
import styles from "./document.module.css";

const SHOWS: Record<DocumentCase["rule"]["value"], string> = {
  IDENTITY: "and still be valid.", PRE_APPROVAL: "the lender, an amount and until when it is valid.", VERIFIED_FUNDS: "the bank, an amount and a recent date.",
};
const STATUS = { APPROVED: "Approved", PENDING: "Not decided", REJECTED: "Rejected", WITHDRAWN: "Taken back" } as const;
/** What the money on the paper has to fit. */
const MONEY = ["budget", "down", "financing", "timeline"];

type Route = PageProps<"/admin/documents/[documentId]">;
const hrefOf = (documentId: string) => `/admin/documents/${encodeURIComponent(documentId)}`;
/** Read once for the title and the page. */
const read = cache(async (documentId: string) => {
  const me = await requireSessionRole("ADMIN", hrefOf(documentId));
  const found = await documentCase(documentId, me.id);
  if (!found) notFound();
  return { found, me };
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  const { found: { owner, rule } } = await read((await params).documentId);
  return { title: `${owner.name}'s ${rule.sentence}` };
}

/** Does this paper prove what the badge says? The paper beside what the buyer says about the money. */
export default async function DocumentCasePage({ params, searchParams }: Route) {
  const { documentId } = await params;
  const { found, me } = await read(documentId);
  const href = hrefOf(documentId);
  const [frame, waiting] = await Promise.all([openedFrom((await searchParams).show, href, me.id), waitingTotal(me.id)]);
  const { earlier, owner, paper, profile, rule, seen } = found;
  const open = confidentialDocumentAccessEnabled();
  const readable = open && paper.status !== "WITHDRAWN";
  const facts = rule.value === "IDENTITY" ? [] : wishList(profile).filter(({ key }) => MONEY.includes(key));

  return (
    <Page width="wide">
      <DecidingProvider key={href} needs={[{ id: paper.id, name: rule.sentence }]}>
        <CaseBar back={{ href: owner.href, label: owner.name }} frame={frame} here={{ href, label: rule.label }} />
        <KeepFresh waiting={waiting} />
        <CaseHead side={<PersonLine known={owner.known} person={owner}>Joined {date(owner.since)}</PersonLine>} title={rule.label} />
        <ToDecision />
        <div className={readable ? "split" : undefined}>
          {readable ? (
            <div className={styles.paper}>
              <Papers shut={paper.status !== "PENDING"}>
                <PaperView letter="1" paper={paper} title={rule.label} titled={false}>Should show <strong>{owner.name}</strong>{rule.value === "IDENTITY" ? " " : ", "}{SHOWS[rule.value]}</PaperView>
              </Papers>
            </div>
          ) : null}
          <aside className="rail">
            {facts.length ? <section className="section"><h2>What {firstName(owner)} says</h2><FactList facts={facts} /></section> : null}
            {earlier.list.length ? (
              <section className="section">
                <h2>Also sent</h2>
                <BeforeList
                  list={earlier.list.map(({ id, reason, sentAt, status }) => ({
                    id, note: reason, what: <><Link className="link" href={hrefOf(id)}>{STATUS[status]}</Link>, sent <Ago at={sentAt} sentence /></>,
                  }))}
                  more={earlier.more}
                />
              </section>
            ) : null}
          </aside>
        </div>
        <DocumentDecision fields={{ documentId, seen, ...frame ? { show: frame.list } : {} }} found={found} open={open} />
      </DecidingProvider>
    </Page>
  );
}
