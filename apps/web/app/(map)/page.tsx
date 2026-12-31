import { readSearch, writeSearch, type SearchQuery } from "@liber/validators";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SearchPage } from "../../components/search/search-page";
import { SellerAccessNote } from "../../components/seller-access-note";
import { SiteFooter } from "../../components/shell/footer";
import { NewsRefresh } from "../../components/shell/news-refresh";
import { packArea, unpackArea } from "../../lib/areas";
import { endTime } from "../../lib/format";
import type { SearchResult } from "../../lib/search-answer";
import { visibleTo } from "../../lib/search-facts";
import { fromOldAddress, isOldAddress } from "../../lib/search-old-address";
import { searchTitle } from "../../lib/search-words";
import { areaBySlug } from "../../server/areas/catalogue";
import { comparesHomes, hasRole, seesBuyers, type SessionUser } from "../../server/authz";
import { AppError } from "../../server/core/errors";
import { reach } from "../../server/core/outage";
import { myHomes } from "../../server/homes/mine";
import { nextForBuyer, type NextForBuyer } from "../../server/invites/next";
import { searchDemand } from "../../server/search/demand";
import { limitSearches } from "../../server/search/limits";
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
  if (isOldAddress(params)) redirect(fromOldAddress(params));
  const { query } = readSearch(params);
  const asOf = new Date().toISOString();
  const user = await getSessionUser();
  const full = user !== null && seesBuyers(user);
  const buying = user !== null && !full && hasRole(user, "BUYER") && !hasRole(user, "SELLER");
  const [result, homes, saved, area, next] = await reach(Promise.all([
    firstAnswer(user, query), user && comparesHomes(user) ? homesOf(user.id) : [], full ? savedMarks(user.id) : NONE_SAVED, query.area ? areaBySlug(query.area) : null,
    buying ? nextForBuyer(user.id) : null,
  ]));
  return (
    <SearchPage
      area={area && unpackArea(packArea(area))}
      first={{ result, text: writeSearch(visibleTo(full, query, homes.find(({ id }) => id === query.home))) }}
      footer={<SiteFooter />}
      homes={homes}
      note={user ? <><Note homes={homes.length} next={next} user={user} />{full || !hasRole(user, "SELLER") ? <NewsRefresh asOf={asOf} /> : null}</> : null}
      saved={saved}
      viewer={{ full, id: user?.id ?? null }}
    />
  );
}

/** Why somebody sees less than an approved seller, or what brings them further. For a buyer what waits for them comes first. */
function Note({ homes, next, user }: { homes: number; next: NextForBuyer | null; user: SessionUser }) {
  if (hasRole(user, "ADMIN")) return null;
  if (seesBuyers(user)) return homes ? null : <p className="soft"><Link className="link" href="/seller/properties/new">Add your home</Link> to see who fits it.</p>;
  if (hasRole(user, "SELLER")) return <SellerAccessNote user={user} />; // which keeps the page current itself
  const [words, way, href = "/buyer/profile"] = next ? nextNote(next) : profileNote(user.buyerProfile);
  return <p className="soft">{words} <Link className="link" href={href}>{way}</Link></p>;
}

type NoteParts = [words: string, way: string, href?: string];

const nextNote = (next: NextForBuyer): NoteParts => (next.kind === "invite"
  ? [`Reply to ${next.name} by ${endTime(next.at)}.`, "See invite", `/buyer/invites/${next.id}`] : [`Your next tour: ${endTime(next.at)}.`, "See tour", "/tours"]);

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
