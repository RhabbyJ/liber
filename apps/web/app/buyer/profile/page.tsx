import { readSearch } from "@liber/validators";
import type { Metadata } from "next";
import { FirstProfile } from "../../../components/profile/first-profile";
import { JustPublished, MyProfile } from "../../../components/profile/my-profile";
import { verificationNews } from "../../../components/verification/words";
import { answersFrom, chosenArea } from "../../../lib/buyer-profile";
import { areaBySlug } from "../../../server/areas/catalogue";
import { checkAhead } from "../../../server/identity/check";
import { ownProfile, profileNews, wellKnownPlaces } from "../../../server/buyer/profile";
import { verification } from "../../../server/buyer/verification";
import { requireSessionRole } from "../../../server/session";

export const metadata: Metadata = { title: "Your profile" };

export default async function BuyerProfilePage({ searchParams }: PageProps<"/buyer/profile">) {
  const user = await requireSessionRole("BUYER", "/buyer/profile");
  const id = user.buyerProfile?.id;
  const [profile, places, news, standings, { from, published }] = await Promise.all([
    ownProfile(user), wellKnownPlaces(), id ? profileNews(id) : { invites: 0, views: { total: 0, week: 0 } }, id ? verification(user.id, id, null) : [], searchParams,
  ]);
  if (!profile.publishedAt) {
    // From the map to here by signing up, see auth-intent.ts. Whatever they have answered themselves counts.
    const taken = typeof from === "string" && profile.status === null ? await answersOfSearch(from) : undefined;
    return <FirstProfile answers={profile.answers} idCheck={await checkAhead(user.id)} me={profile.facts} places={places} taken={taken} />;
  }
  const verified = verificationNews(standings);
  if (published && profile.status === "ACTIVE" && !profile.hidden) return <JustPublished profile={profile} verified={verified} />;
  return <MyProfile news={news} places={places} profile={profile} verified={verified} />;
}

async function answersOfSearch(address: string) {
  const { query } = readSearch(address);
  const taken = answersFrom(query, chosenArea(query.area ? await areaBySlug(query.area) ?? undefined : undefined));
  return Object.keys(taken).length ? taken : undefined;
}
