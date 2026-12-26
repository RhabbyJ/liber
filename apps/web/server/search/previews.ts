import { prisma } from "@liber/db";
import { matchHome, type HomeToMatch } from "../../lib/match";
import type { PreviewFacts } from "../../lib/search-answer";
import { fitText } from "../../lib/search-text";
import { activeBadges, buyerWishes, wishesSelect } from "../buyers/facts";
import { personSelect, publicPerson } from "../people";
import { inOrder, type PlaceRank } from "./cards";
import { PREVIEW_STEP } from "./demand-query";

/**
 * Buyers for people who may not open profiles. Every field here is on the list in docs/product/V1_DEFINITION.md; financing,
 * timing, the note and anything that identifies a person are not. The budget is the rounded one the search used, so
 * neither the card nor a filter tells the exact number.
 */
export async function previewsOf(buyerProfileIds: string[], facts: Omit<HomeToMatch, "inArea"> | null, rank: PlaceRank): Promise<PreviewFacts[]> {
  if (!buyerProfileIds.length) return [];
  const profiles = await prisma.buyerProfile.findMany({
    select: {
      ...wishesSelect, id: true, user: { select: personSelect },
      badges: { orderBy: { badgeType: "asc" }, select: { badgeType: true, coversBudget: true, expiresAt: true, isTest: true }, where: { status: "ACTIVE" } },
    },
    where: { id: { in: buyerProfileIds } },
  });
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  return buyerProfileIds.flatMap((id) => {
    const profile = byId.get(id);
    if (!profile) return [];
    const { areas, budgetMax, budgetMin, ...wishes } = buyerWishes(profile);
    const { color, name } = publicPerson(profile.user);
    const rounded = {
      ...wishes,
      areas: inOrder(areas, rank).map(({ name, slug }) => ({ name, slug })),
      budgetMax: budgetMax && Math.ceil(budgetMax / PREVIEW_STEP) * PREVIEW_STEP,
      budgetMin: (budgetMin && Math.floor(budgetMin / PREVIEW_STEP) * PREVIEW_STEP) || null,
    };
    return [{
      badges: activeBadges(profile.badges, budgetMax).map((badge) => ({ ...badge, expiresAt: null })),
      fit: facts && fitText(matchHome(facts, { ...rounded, areas: [] })),
      person: { color, name },
      wishes: rounded,
    }];
  });
}
