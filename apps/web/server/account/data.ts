import { prisma } from "@liber/db";
import { personSelect, publicPerson } from "../people";

/**
 * Everything LiberDoor keeps about somebody, for themselves, as a file. What others wrote to them is in their chats and is not
 * repeated here: it is the others' data. Papers and photos are named, and can be opened on their own pages as long as they are kept.
 */
export async function myData(userId: string) {
  const sentPaper = { documentType: true, fileRemovedAt: true, originalFilename: true, ownershipEvidenceKind: true, rejectionReason: true, reviewedAt: true, reviewStatus: true, uploadedAt: true } as const;
  const other = { select: { user: { select: personSelect } }, where: { userId: { not: userId } } } as const;
  const [account, chats, letters, blocked, reports] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      select: {
        buyerProfile: {
          omit: { hiddenAs: true, hiddenByUserId: true, id: true, userId: true },
          include: {
            badges: { select: { badgeType: true, coversBudget: true, endedAt: true, endedReason: true, expiresAt: true, issuedAt: true, status: true } },
            desiredServiceAreas: { orderBy: { position: "asc" }, select: { serviceArea: { select: { label: true } } } }, documents: { select: sentPaper },
          },
        },
        buyerMarks: { select: { buyerProfile: { select: { user: { select: personSelect } } }, hiddenAt: true, lastViewedAt: true, note: true, savedAt: true } },
        createdAt: true, email: true,
        identityChecks: { select: { amountCents: true, createdAt: true, expiresAt: true, nameOnId: true, paidAt: true, redactedAt: true, status: true, verifiedAt: true } },
        lastActiveAt: true, loiOwnCosts: { select: { costs: true, propertyId: true } }, name: true,
        notificationPreference: { omit: { userId: true } }, notifications: { orderBy: { createdAt: "desc" }, select: { body: true, createdAt: true, title: true } }, roles: true,
        savedSearches: { select: { alert: true, createdAt: true, name: true, query: true } },
        sellerAccess: { select: { createdAt: true, reason: true, reviewedAt: true, status: true } },
        sellerProperties: {
          include: { documents: { select: sentPaper }, images: { select: { caption: true, createdAt: true } } }, omit: { addressFingerprint: true, authorityAttestedByUserId: true, ownerUserId: true, providerPropertyId: true, recordOwner: true, recordOwnerVersion: true },
        },
        sellerSubscriptions: { select: { createdAt: true, plan: true, renews: true, status: true, until: true } }, termsAcceptedAt: true, termsVersion: true,
      },
      where: { id: userId },
    }),
    prisma.conversation.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        createdAt: true, invite: { select: { buyerNote: true, buyerProfile: { select: { userId: true } }, message: true, sellerId: true } },
        messages: { orderBy: { seq: "asc" }, select: { body: true, createdAt: true }, where: { senderUserId: userId } }, participants: other, propertySnapshot: true,
        tours: { select: { durationMinutes: true, slots: true, startsAt: true, status: true } },
      },
      where: { participants: { some: { userId } } },
    }),
    prisma.loiRevision.findMany({ orderBy: { submittedAt: "asc" }, select: { negotiation: { select: { propertySnapshot: true, status: true } }, sequence: true, submittedAt: true, terms: true }, where: { submittedByUserId: userId } }),
    prisma.userBlock.findMany({ select: { blocked: { select: personSelect }, createdAt: true, reason: true }, where: { blockerUserId: userId } }),
    prisma.messageReport.findMany({ select: { category: true, createdAt: true, details: true, status: true }, where: { reporterUserId: userId } }),
  ]);
  const { buyerMarks, buyerProfile, ...mine } = account;
  return {
    account: mine,
    blocked: blocked.map(({ blocked: person, ...one }) => ({ ...one, person: publicPerson(person).name })),
    buyerProfile: buyerProfile && { ...buyerProfile, desiredServiceAreas: buyerProfile.desiredServiceAreas.map(({ serviceArea }) => serviceArea.label) },
    chats: chats.map(({ invite: { buyerNote, buyerProfile: profile, message, sellerId }, participants, propertySnapshot, ...chat }) => ({
      ...chat, home: propertySnapshot, with: participants.map(({ user }) => publicPerson(user).name),
      ...(sellerId === userId ? { invite: message } : {}), ...(profile.userId === userId ? { note: buyerNote } : {}),
    })),
    letters, reports,
    savedBuyers: buyerMarks.map(({ buyerProfile: { user }, ...mark }) => ({ ...mark, buyer: publicPerson(user).name })),
  };
}
