import { readSearch, writeSearch, type SearchQuery } from "@liber/validators";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import { LAST_HOME } from "../../components/buyer/last-home";
import { SearchPage } from "../../components/search/search-page";
import { SellerAccessNote } from "../../components/seller-access-note";
import { SiteFooter } from "../../components/shell/footer";
import { NewsRefresh } from "../../components/shell/news-refresh";
import { packArea, unpackArea } from "../../lib/areas";
import { endTime } from "../../lib/format";
import type { SearchResult } from "../../lib/search-answer";
import { visibleTo } from "../../lib/search-facts";
import { searchTitle } from "../../lib/search-words";
import { areaBySlug } from "../../server/areas/catalogue";
import { comparesHomes, hasRole, seesBuyers, type SessionUser } from "../../server/authz";
import { sellerStep, type SellerStep } from "../../server/buyers/seller-step";
import { AppError } from "../../server/core/errors";
import { reach } from "../../server/core/outage";
import { myHomes } from "../../server/homes/mine";
import { nextForBuyer, type NextForBuyer } from "../../server/invites/next";
import { searchDemand } from "../../server/search/demand";
import { limitSearches } from "../../server/search/limits";
import { countMatches } from "../../server/search/matches";
import { savedMarks, type SavedMarks } from "../../server/search/saved-searches";
import { getSessionUser } from "../../server/session";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const homesOf = cache(myHomes);
const NONE_SAVED: SavedMarks = { asOf: "", marks: [] };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { query } = readSearch(await searchParams);
  if (!writeSearch(query)) return { alternates: { canonical: "/" } };
  const user = query.home ? await getSessionUser() : null;
  const home = user && comparesHomes(user) ? (await homesOf(user.id)).find(({ id }) => id === query.home) : null;
  // In an outage the page says so, not its name.
  const area = query.area ? await areaBySlug(query.area).catch(() => null) : null;
  return { alternates: { canonical: area ? `/?area=${area.slug}` : "/" }, title: searchTitle(query, { area, home }) };
}

/** Who wants to buy where: the heart of LiberDoor. */
export default async function MapPage({ searchParams }: Props) {
  const params = await searchParams;
  const { query } = readSearch(params);
  const asOf = new Date().toISOString();
  const user = await getSessionUser();
  const full = user !== null && seesBuyers(user);
  const isAdmin = user !== null && hasRole(user, "ADMIN");
  const [buys, sells] = [user !== null && !isAdmin && hasRole(user, "BUYER"), user !== null && !isAdmin && hasRole(user, "SELLER")];
  const [result, homes, saved, area, next, step, fitting] = await reach(Promise.all([
    firstAnswer(user, query), user && comparesHomes(user) ? homesOf(user.id) : [], full ? savedMarks(user.id) : NONE_SAVED, query.area ? areaBySlug(query.area) : null,
    buys ? nextForBuyer(user!.id) : null, sells && !full ? sellerStep(user!.id) : null, sells && full && !query.home ? homeWithBuyers(user!) : null,
  ]));
  return (
    <SearchPage
      area={area && unpackArea(packArea(area))}
      buying={buys && !sells}
      first={{ result, text: writeSearch(visibleTo(full, query, homes.find(({ id }) => id === query.home))) }}
      fitting={fitting}
      footer={<SiteFooter />}
      homes={homes}
      note={user ? <><Note buys={buys} homes={homes.length} next={next} sells={sells} step={step} user={user} />{step ? null : <NewsRefresh asOf={asOf} />}</> : null}
      saved={saved}
      step={step}
      viewer={{ full, id: user?.id ?? null }}
    />
  );
}

/** The home this seller used last, or the one that can invite and fits most buyers, and how many those are. */
async function homeWithBuyers(seller: SessionUser) {
  const [homes, last] = [(await homesOf(seller.id)).filter(({ ready }) => ready), (await cookies()).get(LAST_HOME)?.value];
  const used = homes.filter(({ id }) => id === last);
  const counts = homes.length ? await countMatches(seller, (used.length ? used : homes).map(({ id }) => id)) : null;
  const [most] = [...counts ?? []].sort(([, a], [, b]) => b.exact - a.exact || b.close - a.close);
  return most ? { ...most[1], homeId: most[0] } : null;
}

/**
 * Why somebody sees less than an approved seller, or what brings them further. For a buyer what waits for them comes first.
 * Whoever buys and sells reads both. <SellerAccessNote> keeps the page current itself.
 */
function Note({ buys, homes, next, sells, step, user }: { buys: boolean; homes: number; next: NextForBuyer | null; sells: boolean; step: SellerStep | null; user: SessionUser }) {
  const { buyerProfile: profile } = user;
  const unfinished = !profile || profile.status === "DRAFT";
  const both = buys && step?.kind === "verify" && unfinished;
  const [words, way, href = "/buyer/profile"] = next ? nextNote(next) : profileNote(profile);
  return (
    <>
      {buys && !both && (!sells || next || unfinished) ? <p className="soft">{words} <Link className="link" href={href}>{way}</Link></p> : null}
      {step ? <SellerAccessNote buying={both} user={user} /> : null}
      {sells && !step && !homes ? <p className="soft"><Link className="link" href="/seller/properties/new">Add your home</Link> to see who fits it.</p> : null}
    </>
  );
}

type NoteParts = [words: string, way: string, href?: string];

function nextNote(next: NextForBuyer): NoteParts {
  switch (next.kind) {
    case "agreed": return [`You and ${next.name} agreed on terms.`, "See what's next", `/negotiations/${next.id}`];
    case "invite": return [`Reply to ${next.name} by ${endTime(next.at)}.`, "See invite", `/buyer/invites/${next.id}`];
    case "letter": return [`Answer ${next.name}'s LOI by ${endTime(next.at)}.`, "See LOI", `/negotiations/${next.id}`];
    case "tour": return [`Your next tour: ${endTime(next.at)}.`, "See tour", "/tours"];
  }
}

/** Why sellers do not find this buyer, and what would change that. While they do, what all these people are to them. */
function profileNote(profile: SessionUser["buyerProfile"]): NoteParts {
  if (!profile) return ["Sellers can't find you yet.", "Create your profile"];
  if (profile.hidden) return ["Your profile is hidden.", "See why"];
  if (profile.status === "DRAFT") return ["Your profile isn't finished yet.", "Finish it"];
  if (profile.status === "PAUSED") return ["Your profile is paused. Sellers can't find you.", "Turn it on"];
  return ["These are buyers like you. Homes stay private: sellers invite you to theirs.", "See your invites", "/buyer/invites"];
}

async function firstAnswer(viewer: SessionUser | null, query: SearchQuery): Promise<SearchResult> {
  try {
    await limitSearches({ headers: await headers(), viewer });
    return { answer: await searchDemand(viewer, query), ok: true };
  } catch (error) {
    // The page is worth having while one has to wait.
    if (error instanceof AppError && error.code === "RATE_LIMITED") return { message: error.message, ok: false };
    throw error;
  }
}
