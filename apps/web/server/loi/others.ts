import { prisma } from "@liber/db";
import type { LoiRole } from "@liber/validators";
import { dealWords } from "../../lib/deal-text";
import { firstName, type Person } from "../../lib/person";
import { dealNames, dealsOf, dealState } from "../deals/deals";
import { homeName } from "../homes/facts";
import { personSelect, publicPerson } from "../people";
import { lettersOf, pausesAmong } from "./letters";

/** Somebody else this person still deals with, although they have agreed on terms: another buyer for the home, or the seller of another one. */
export type OtherDeal = { /** A buyer reads which home it is, a seller which buyer. */ about: string; href: string; id: string; person: Person; stands: string };

type Agreed = { inviteId: string; propertyId: string; role: LoiRole };

/** Nobody is told by LiberDoor that there is an agreement. Whoever made it sees here who may still be waiting. */
export async function othersGoing(viewerId: string, { inviteId, propertyId, role }: Agreed): Promise<OtherDeal[]> {
  const rows = role === "SELLER"
    ? await prisma.$queryRaw<{ id: string }[]>`SELECT invite_id AS id FROM app_private.deals WHERE property_id = ${propertyId} AND phase <> 'ENDED' AND invite_id <> ${inviteId} ORDER BY invite_id DESC`
    : await prisma.$queryRaw<{ id: string }[]>`SELECT invite_id AS id FROM app_private.deals WHERE buyer_id = ${viewerId}::uuid AND phase <> 'ENDED' AND property_id <> ${propertyId} ORDER BY invite_id DESC`;
  if (!rows.length) return [];
  const ids = rows.map(({ id }) => id);
  const deals = await dealsOf(prisma, viewerId, { inviteIds: ids });
  const [names, letters, people] = await Promise.all([
    dealNames(prisma, ids), lettersOf(viewerId, deals.map(({ conversationId }) => conversationId)),
    prisma.user.findMany({ select: personSelect, where: { id: { in: deals.map(({ otherId }) => otherId) } } }),
  ]);
  const personOf = new Map(people.map((person) => [person.id, publicPerson(person)]));
  return ids.flatMap((id) => {
    const deal = deals.find((one) => one.inviteId === id);
    const person = deal && personOf.get(deal.otherId);
    if (!deal || !person) return [];
    const about = role === "SELLER" ? person.name : names.get(id)!.home;
    const href = role === "SELLER" || deal.acceptedAt ? `/messages/${deal.conversationId}` : `/buyer/invites/${id}`;
    return [{ about, href, id, person, stands: letters.get(deal.conversationId)?.label ?? dealWords(dealState(deal), role).label }];
  });
}

/** With whom somebody has terms already that still stand: a seller's other buyers for this home, by first name, or a buyer's other homes. `isBound`: there is a contract by now. */
export async function othersAgreed(viewerId: string, role: LoiRole, propertyId: string) {
  const letters = await prisma.loiNegotiation.findMany({
    orderBy: { closedAt: "asc" },
    select: { buyer: { select: personSelect }, contractAt: true, conversationId: true, saleClosedAt: true, property: { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } } },
    where: { fellThroughAt: null, status: "TERMS_ALIGNED", ...(role === "SELLER" ? { propertyId, sellerUserId: viewerId } : { buyerUserId: viewerId, propertyId: { not: propertyId } }) },
  });
  const pauses = await pausesAmong(letters.map(({ conversationId }) => conversationId));
  return letters.filter(({ conversationId }) => pauses.get(conversationId) !== "ENDED").map(({ buyer, contractAt, property, saleClosedAt }) => (
    { isBound: Boolean(contractAt ?? saleClosedAt), name: role === "SELLER" ? firstName(publicPerson(buyer)) : homeName(property) }));
}
