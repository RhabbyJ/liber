import { prisma } from "@liber/db";

/** How far back the lines go. */
export const WEEKS = 8;

export type Measure = {
  /** Its heading in the table, where every number is what one week added: "Invites sent". */
  each: string;
  label: string;
  /** How many there are at this moment, or null for something that only happens. */
  now: number | null;
  /** What each week added, oldest first. The last one is the seven days up to now. */
  weeks: number[];
};
export type Numbers = { measures: Measure[]; weeks: { from: string; to: string }[] };

/** In the order of the way people take: they come, become visible, are invited, answer, talk, meet, write a letter. */
const MEASURES = [
  { each: "New people", key: "people", label: "People" },
  { each: "Buyers published", key: "buyers", label: "Published buyers" },
  { each: "Homes verified", key: "homes", label: "Homes ready for invites" },
  { each: "Chats opened", key: "chats", label: "Open chats" },
  { each: "Invites sent", key: "sent", label: "Invites sent" },
  { each: "Invites answered", key: "answered", label: "Invites answered" },
  { each: "Tours agreed", key: "tours", label: "Tours agreed" },
  { each: "Letters of intent sent", key: "letters", label: "Letters of intent sent" },
] as const;
type Key = (typeof MEASURES)[number]["key"];

/**
 * How LiberDoor goes, counted from the tables at this moment: nothing is tracked for it. Weeks are seven days back from now,
 * so the present one is as long as the others. What was undone since does not count: a cancelled tour, a hidden profile.
 */
export async function numbers(): Promise<Numbers> {
  const [now, added] = await Promise.all([
    prisma.$queryRaw<{ at: Date; buyers: number; chats: number; homes: number; people: number }[]>`
      SELECT now() AS at,
        (SELECT count(*)::integer FROM public."User") AS people,
        (SELECT count(*)::integer FROM app_private.listed_buyers) AS buyers,
        (SELECT count(*)::integer FROM app_private.ready_homes home JOIN app_private.active_sellers seller ON seller.user_id = home.owner_id) AS homes,
        (SELECT count(*)::integer FROM app_private.deals WHERE phase = 'OPEN' AND hold IS NULL) AS chats`,
    prisma.$queryRaw<{ count: number; key: Key; week: number }[]>`
      SELECT key, greatest(0, floor(extract(epoch FROM timezone('utc', now()) - at) / 604800))::integer AS week, count(*)::integer AS count
      FROM (
        SELECT 'people' AS key, "createdAt" AS at FROM public."User"
        UNION ALL
        SELECT 'buyers', profile."publishedAt" FROM app_private.listed_buyers listed JOIN public."BuyerProfile" profile ON profile.id = listed.profile_id
        UNION ALL
        SELECT 'homes', approved.at FROM app_private.ready_homes home JOIN app_private.active_sellers seller ON seller.user_id = home.owner_id
        CROSS JOIN LATERAL (
          SELECT max("reviewedAt") AS at FROM public."PropertyVerificationDecision"
          WHERE "propertyId" = home.property_id AND "propertyIdentityVersion" = home.version AND decision = 'APPROVED'
        ) approved
        UNION ALL
        SELECT 'sent', "sentAt" FROM public."Invite"
        UNION ALL
        SELECT 'answered', coalesce("acceptedAt", CASE WHEN "endReason" = 'DECLINED' THEN "endedAt" END) FROM public."Invite"
        UNION ALL
        SELECT 'chats', "acceptedAt" FROM public."Invite"
        UNION ALL
        SELECT 'tours', timezone('utc', "decidedAt") FROM public."Tour" WHERE status IN ('CONFIRMED', 'DONE')
        UNION ALL
        SELECT 'letters', "submittedAt" FROM public."LoiRevision" WHERE sequence = 1
      ) happened
      WHERE at > timezone('utc', now()) - ${WEEKS * 7} * interval '1 day' GROUP BY 1, 2`,
  ]);
  const { at, ...there } = now[0]!;
  const back = (weeks: number) => new Date(at.getTime() - weeks * 7 * 86_400_000).toISOString();
  const oldestFirst = Array.from({ length: WEEKS }, (_, index) => WEEKS - 1 - index);
  return {
    measures: MEASURES.map(({ each, key, label }) => ({
      each, label, now: key in there ? there[key as keyof typeof there] : null,
      weeks: oldestFirst.map((week) => added.find((row) => row.key === key && row.week === week)?.count ?? 0),
    })),
    weeks: oldestFirst.map((week) => ({ from: back(week + 1), to: back(week) })),
  };
}
