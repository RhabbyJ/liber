// Labelled test people for the local database. stack.mjs only connects to this computer,
// so these accounts and this password exist nowhere else.
//
//   buyer@liber.test       a buyer with conversations and invites in every state
//   seller@liber.test      an approved seller with two invite-ready homes, a draft and saved buyers
//   seller2@liber.test     another approved seller, for the other side of the buyer's inbox
//   newseller@liber.test   a seller still waiting for approval
//   admin@liber.test       an admin with documents, a seller and a report to review. After the password: npm run dev -- code
//   buyer2 … buyer60       the other buyers on the map
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { giveLoginCodes } from "./login-code.mjs";
import { TERMS_VERSION } from "../../apps/web/lib/terms.ts";
import { photoVariants } from "../../apps/web/server/photos/variants.ts";

// The Supabase library is installed for the web app only.
const { createClient } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@supabase/supabase-js");

export const PASSWORD = "local-test-only";

export const TEST_BUYER = {
  name: "Maya Rivera", areas: ["pasadena", "south-pasadena", "altadena"], financing: "CONVENTIONAL", types: ["HOME"], budget: [900_000, 1_250_000], down: 260_000,
  beds: 3, baths: 2, feet: [1_500, null], conditions: ["MOVE_IN_READY", "MILD_FIXER"], must: ["YARD"], nice: ["GARAGE", "FIREPLACE"], timeline: "THREE_MONTHS",
  badges: ["PRE_APPROVED"], bio: "Looking for a house with a yard for a vegetable garden and room for a home office. Flexible on the closing date.",
};

const OTHER_BUYERS = [
  { name: "Daniel Cho", areas: ["glendale", "burbank"], financing: "CASH", types: ["CONDO", "TOWNHOUSE"], budget: [550_000, 780_000], beds: 2, baths: 2, must: ["PARKING"], nice: ["POOL", "ELEVATOR"], conditions: ["MOVE_IN_READY"], timeline: "ASAP", badges: ["VERIFIED_FUNDS"], bio: "Cash purchase, ready to close in three weeks." },
  { name: "Priya Shah", areas: ["santa-monica", "venice", "mar-vista"], financing: "CONVENTIONAL", types: ["TOWNHOUSE", "CONDO"], budget: [1_400_000, 1_900_000], down: 420_000, beds: 3, baths: 2.5, must: ["GARAGE"], nice: ["VIEW", "LAUNDRY"], conditions: ["MOVE_IN_READY"], timeline: "SIX_MONTHS" },
  { name: "Marcus Bell", areas: ["san-fernando-valley"], financing: "CONVENTIONAL", types: ["HOME"], budget: [1_600_000, 2_300_000], down: 600_000, beds: 4, baths: 3.5, feet: [2_600, null], must: ["POOL", "YARD"], nice: ["ADU"], conditions: ["MOVE_IN_READY", "MILD_FIXER"], timeline: "FLEXIBLE", bio: "Selling a home in the Valley and buying a larger one nearby." },
  { name: "Elena Voss", areas: ["long-beach"], financing: "OTHER", types: ["CONDO"], budget: [420_000, 600_000], down: 120_000, beds: 1, baths: 1, must: ["PARKING"], nice: ["PATIO"], timeline: "YEAR" },
  { name: "Tomas Becker", areas: ["malibu", "calabasas", "agoura-hills"], financing: "CASH", types: ["LAND"], budget: [900_000, 2_000_000], lot: [10_000, null], timeline: "FLEXIBLE", bio: "Looking for a buildable lot with road access." },
  { name: "Aisha Grant", areas: ["90042", "eagle-rock", "pasadena"], financing: "CONVENTIONAL", types: ["HOME"], budget: [850_000, 1_200_000], down: 230_000, beds: 3, baths: 2, nice: ["YARD", "CENTRAL_AIR"], conditions: ["MILD_FIXER", "FIXER"], timeline: "THREE_MONTHS", bio: "Happy to take on a kitchen or bathroom that needs work." },
];

const HOMES = [
  { address: "1248 Sample Grove Avenue", city: "Pasadena", zip: "91104", at: [34.1684, -118.1290], type: "HOME", price: 1_150_000, beds: 3, baths: 2, feet: 1_720, lot: 6_400, built: 1948, stories: 1, parking: 2, condition: "MOVE_IN_READY", features: ["GARAGE", "YARD", "FIREPLACE", "SINGLE_STORY"], photos: ["house-1", "house-4", "house-3"] },
  { address: "905 Sample Court", unit: "Unit 4", city: "Glendale", zip: "91203", at: [34.1533, -118.2632], type: "CONDO", price: 720_000, beds: 2, baths: 2, feet: 1_180, built: 2006, stories: 1, parking: 2, hoa: 465, condition: "MOVE_IN_READY", features: ["PARKING", "ELEVATOR", "LAUNDRY"], photos: ["condo-1", "condo-2"] },
  { address: "77 Sample Canyon Road", city: "Malibu", zip: "90265", at: [34.0390, -118.6920], type: "LAND", price: 1_400_000, lot: 21_000, draft: true, photos: ["land-1"] },
];

const OTHER_HOMES = [
  { address: "5310 Sample Hill Drive", city: "Los Angeles", zip: "90042", at: [34.1139, -118.1920], type: "HOME", price: 1_080_000, beds: 3, baths: 2, feet: 1_540, lot: 5_200, built: 1926, stories: 1, parking: 1, condition: "MILD_FIXER", features: ["YARD", "VIEW"], photos: ["house-2", "house-5"] },
  { address: "842 Sample Terrace", city: "Santa Monica", zip: "90403", at: [34.0322, -118.4931], type: "TOWNHOUSE", price: 1_745_000, beds: 3, baths: 2.5, feet: 1_810, built: 1998, stories: 2, parking: 2, hoa: 520, condition: "MOVE_IN_READY", features: ["GARAGE", "PATIO", "LAUNDRY"], photos: ["townhouse-1", "townhouse-2"] },
  { address: "60 Sample Orchard Lane", city: "South Pasadena", zip: "91030", at: [34.1161, -118.1503], type: "HOME", price: 1_240_000, beds: 3, baths: 2, feet: 1_660, lot: 5_900, built: 1939, stories: 1, parking: 1, condition: "MOVE_IN_READY", features: ["YARD", "GARAGE", "CENTRAL_AIR"], photos: ["house-6"] },
];

export function adminClient(keys) {
  return createClient(keys.API_URL, keys.SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
}

export async function seedPeople(client, keys) {
  // The invites are saved together with everything else, so they show that the seeding finished.
  const { rows: [seller] } = await client.query(`SELECT id FROM public."User" WHERE email = 'seller@liber.test'
    AND EXISTS (SELECT 1 FROM public."Invite" WHERE "sellerId" = "User".id)`);
  if (seller) {
    const { rows } = await client.query(`SELECT id FROM public."User" WHERE email = 'admin@liber.test'`);
    await giveLoginCodes(client, rows.map(({ id }) => id));
    await client.query(`UPDATE public."User" SET "termsVersion" = $1, "termsAcceptedAt" = now() WHERE email LIKE '%@liber.test' AND "termsVersion" IS DISTINCT FROM $1`, [TERMS_VERSION]);
    // Real invites close after 48 hours. Keep the unanswered test invites open: new ones for long, seen ones for a little while.
    await client.query(`UPDATE public."Invite" SET "sentAt" = timezone('utc', now()) - left_open.since, "expiresAt" = timezone('utc', now()) - left_open.since + interval '48 hours'
      FROM (VALUES (true, interval '1 hour'), (false, interval '43 hours')) AS left_open(fresh, since)
      WHERE left_open.fresh = ("viewedAt" IS NULL) AND "acceptedAt" IS NULL AND "endedAt" IS NULL
        AND "sellerId" IN (SELECT id FROM public."User" WHERE email IN ('seller@liber.test', 'seller2@liber.test'))`);
    // Nobody logs in as most of the buyers. Those who stay away are paused after two months, which would empty the map.
    await client.query(`UPDATE public."User" SET "lastActiveAt" = timezone('utc', now()) - random() * interval '20 days'
      WHERE email ~ '^buyer[0-9]*@liber[.]test$' AND ("lastActiveAt" IS NULL OR "lastActiveAt" < timezone('utc', now()) - interval '20 days')`);
    return;
  }
  console.log("Adding the test people.");
  const supabase = adminClient(keys);
  const crowd = [...OTHER_BUYERS, ...madeUpBuyers(59 - OTHER_BUYERS.length)];
  const [maya, nora, theo, owen, avery, ...crowdIds] = await createAccounts(client, supabase, [
    { email: "buyer@liber.test", name: TEST_BUYER.name, role: "BUYER" },
    { email: "seller@liber.test", name: "Nora Ellison", role: "SELLER" },
    { email: "seller2@liber.test", name: "Theo Marsh", role: "SELLER" },
    { email: "newseller@liber.test", name: "Owen Pratt", role: "SELLER" },
    { email: "admin@liber.test", name: "Avery Quinn", role: "ADMIN" },
    ...crowd.map(({ name }, index) => ({ email: `buyer${index + 2}@liber.test`, name, role: "BUYER" })),
  ]);
  // Uploads happen before the transaction, so a slow one never holds locks.
  const photos = await Promise.all([[nora, HOMES], [theo, OTHER_HOMES]].flatMap(([owner, homes]) => homes.map((home) => storePhotos(supabase, owner, home.photos))));
  const documents = await storeDocuments(supabase, { nora, priya: crowdIds[1] });

  await client.query("BEGIN");
  await giveSellerAccess(client, nora, "APPROVED");
  await giveSellerAccess(client, theo, "APPROVED");
  await giveSellerAccess(client, owen, "PENDING");
  const mayaProfile = await createBuyerProfile(client, maya, TEST_BUYER, avery);
  const profiles = [];
  for (const [index, buyer] of crowd.entries()) profiles.push(await createBuyerProfile(client, crowdIds[index], buyer, avery));
  const homes = [];
  for (const [owner, list] of [[nora, HOMES], [theo, OTHER_HOMES]]) for (const home of list) homes.push(await createProperty(client, owner, home));
  for (const [index, home] of homes.entries()) await addPhotos(client, home, photos[index]);
  await seedConversations(client, { crowdIds, homes, maya, mayaProfile, nora, profiles, theo });
  await seedReviewWork(client, documents, { land: homes[2], nora, priya: crowdIds[1], priyaProfile: profiles[1] });
  await client.query(`INSERT INTO public."SellerBuyerMark" ("sellerId", "buyerProfileId", "savedAt", "lastViewedAt", note, "updatedAt") VALUES
    ($1, $2, now(), now(), 'Asked about a Saturday tour.', now()),
    ($1, $3, now() - interval '2 days', now() - interval '1 day', NULL, now()),
    ($1, $4, NULL, now() - interval '3 hours', NULL, now())`, [nora, mayaProfile, profiles[5], profiles[2]]);
  await client.query("COMMIT");
}

/** Creates sign-in accounts through real Supabase Auth, then sets the database-controlled role. Reuses those of an interrupted run. */
export async function createAccounts(client, supabase, people) {
  const { rows } = await client.query(`SELECT id, email FROM public."User" WHERE email = ANY($1)`, [people.map(({ email }) => email)]);
  const ids = [];
  for (let from = 0; from < people.length; from += 10) {
    ids.push(...await Promise.all(people.slice(from, from + 10).map(async ({ email, name, role }) => {
      const existing = rows.find((row) => row.email === email);
      if (existing) return existing.id;
      const { data, error } = await supabase.auth.admin.createUser({
        email, email_confirm: true, password: PASSWORD, user_metadata: { name, role: role.toLowerCase() },
      });
      if (error) throw new Error(`Could not create ${email}: ${error.message}`);
      return data.user.id;
    })));
  }
  for (const [index, { name, role }] of people.entries()) {
    await client.query(`UPDATE public."User" SET name = $2, roles = ARRAY[$3]::public."UserRole"[], "termsVersion" = $4, "termsAcceptedAt" = now() WHERE id = $1`, [ids[index], name, role, TERMS_VERSION]);
  }
  await giveLoginCodes(client, ids.filter((_, index) => people[index].role === "ADMIN"));
  return ids;
}

export async function giveSellerAccess(client, userId, status) {
  await client.query(`INSERT INTO public."SellerAccess" (id, "userId", status, "reviewedAt", "updatedAt")
    VALUES ($1, $2, $3::public."SellerAccessStatus", CASE WHEN $3 = 'APPROVED' THEN now() END, now())
    ON CONFLICT ("userId") DO UPDATE SET status = excluded.status, "reviewedAt" = excluded."reviewedAt"`, [randomUUID(), userId, status]);
}

export async function createBuyerProfile(client, userId, buyer, adminId = null) {
  const id = randomUUID();
  const [feetMin = null, feetMax = null] = buyer.feet ?? [];
  const [lotMin = null, lotMax = null] = buyer.lot ?? [];
  await client.query(`INSERT INTO public."BuyerProfile" (
      id, "userId", status, bio, financing, timeline, "budgetMin", "budgetMax", "downPayment", "homeTypes", "bedroomsMin", "bathroomsMin",
      "squareFeetMin", "squareFeetMax", "lotSizeMin", "lotSizeMax", conditions, "mustHaves", "niceToHaves",
      "publishedAt", "criteriaChangedAt", "lastRefreshedAt", "createdAt", "updatedAt"
    ) SELECT $1, $2, 'DRAFT', $3, $4::public."Financing", $5::public."BuyingTimeline", $6, $7, $8, $9::public."PropertySubtype"[], $10, $11, $12, $13, $14, $15,
      $16::public."HomeCondition"[], $17, $18, CASE WHEN $19 <> 'DRAFT' THEN moment END, moment, moment, moment, moment
    FROM (SELECT timezone('utc', now()) - make_interval(hours => $20) AS moment) published`, [
    id, userId, buyer.bio ?? null, buyer.financing, buyer.timeline ?? null, ...buyer.budget, buyer.down ?? null, buyer.types, buyer.beds ?? null, buyer.baths ?? null,
    feetMin, feetMax, lotMin, lotMax, buyer.conditions ?? [], buyer.must ?? [], buyer.nice ?? [], buyer.status ?? "ACTIVE", buyer.hoursAgo ?? 2,
  ]);
  for (const [position, slug] of buyer.areas.entries()) {
    const { rowCount } = await client.query(`INSERT INTO public.buyer_desired_service_areas (buyer_profile_id, service_area_id, position)
      SELECT $1, id, $3 FROM public.service_areas WHERE active AND slug = $2`, [id, slug, position]);
    if (!rowCount) throw new Error(`There is no open area called ${slug}.`);
  }
  // Published last: an active profile needs an open place.
  await client.query(`UPDATE public."BuyerProfile" SET status = $2::public."BuyerProfileStatus" WHERE id = $1`, [id, buyer.status ?? "ACTIVE"]);
  for (const badge of adminId ? buyer.badges ?? [] : []) {
    await client.query(`INSERT INTO public."BuyerBadge" (id, "buyerProfileId", "badgeType", "issuedAt", "grantedAt", "expiresAt", "grantedByUserId", "coversBudget", "updatedAt")
      VALUES ($1, $2, $3::public."BadgeType", now(), now(), CASE WHEN $3 = 'PRE_APPROVED' THEN now() + interval '60 days' END, $4,
        CASE WHEN $3 <> 'VERIFIED_IDENTITY' THEN (SELECT "budgetMax" FROM public."BuyerProfile" WHERE id = $2) END, now())`, [randomUUID(), id, badge, adminId]);
  }
  return id;
}

export async function createProperty(client, sellerId, home) {
  const id = randomUUID();
  await client.query(`INSERT INTO public."SellerProperty" (
      id, "ownerUserId", "addressLine1", "addressLine2", city, state, zip, lat, lng, "propertyType", price, bedrooms, bathrooms, "squareFeet", "lotSize",
      "yearBuilt", stories, "parkingSpaces", "hoaMonthly", condition, features, description, "ownershipVerificationStatus",
      "authorityAttestedAt", "authorityAttestedByUserId", "attestationVersion", "authorityAttestedIdentityVersion", "updatedAt"
    ) VALUES ($1, $2, $3, $4, $5, 'CA', $6, $7, $8, $9::public."PropertySubtype", $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::public."HomeCondition", $20,
      'Test property for local checks.', $21::public."PropertyVerificationStatus", $22, $23, $24, $25, now())`, [
    id, sellerId, home.address, home.unit ?? null, home.city, home.zip, ...home.at, home.type, home.price,
    home.beds ?? null, home.baths ?? null, home.feet ?? null, home.lot ?? null, home.built ?? null, home.stories ?? null, home.parking ?? null, home.hoa ?? null,
    home.condition ?? null, home.features ?? [], ...(home.draft ? ["NOT_SUBMITTED", null, null, null, null] : ["APPROVED", new Date(), sellerId, "local-test", 1]),
  ]);
  return id;
}

/** One conversation in each state a person can meet. */
async function seedConversations(client, { crowdIds, homes, maya, mayaProfile, nora, profiles, theo }) {
  const [house, condo, , hill, terrace, orchard] = homes;
  const [daniel, priya, marcus] = crowdIds;

  const planned = await sendTestInvite(client, { answeredAgo: 6, hoursAgo: 20, profileId: mayaProfile, propertyId: house, sellerId: nora });
  await addMessage(client, planned, maya, "I would like to schedule a viewing.", 6, "BUYER_SCHEDULE_VIEWING");
  await addMessage(client, planned, nora, "Saturday works well. Would 11 AM suit you?", 5);
  await addTour(client, planned, { answeredBy: maya, by: nora, slots: [atPacific(4, 11)] });
  await addMessage(client, planned, maya, "Yes, 11 is perfect. Is there parking on the street?", 4);
  await addMessage(client, planned, nora, "Plenty, and you can use the driveway too.", 3);
  for (const person of [maya, nora]) await markRead(client, planned, person);

  await sendTestInvite(client, { hoursAgo: 1, profileId: mayaProfile, propertyId: condo, sellerId: nora });

  const choosing = await sendTestInvite(client, { answeredAgo: 9, hoursAgo: 40, profileId: profiles[0], propertyId: condo, sellerId: nora });
  await addMessage(client, choosing, daniel, "Is the second parking space included?", 9);
  await addMessage(client, choosing, nora, "Yes, both spaces are deeded with the unit.", 8);
  await addTour(client, choosing, { by: daniel, slots: [atPacific(2, 10), atPacific(2, 16), atPacific(3, 12)] });
  await addMessage(client, choosing, daniel, "Any of these times works for me.", 2);

  const almostOver = await sendTestInvite(client, { hoursAgo: 44, profileId: profiles[5], propertyId: house, sellerId: nora, viewed: true });
  await addMessage(client, almostOver, nora, "Would you like more details about the property?", 18, "SELLER_MORE_DETAILS");

  const declined = await sendTestInvite(client, { hoursAgo: 30, profileId: profiles[2], propertyId: house, sellerId: nora, viewed: true });
  await endInvite(client, declined, "DECLINED", marcus);
  const unanswered = await sendTestInvite(client, { hoursAgo: 90, profileId: profiles[6], propertyId: house, sellerId: nora });
  await endInvite(client, unanswered, "EXPIRED", null);

  const unread = await sendTestInvite(client, { answeredAgo: 7, hoursAgo: 30, profileId: mayaProfile, propertyId: hill, sellerId: theo });
  await addMessage(client, unread, maya, "What condition is the roof in?", 7);
  await markRead(client, unread, maya);
  await addMessage(client, unread, theo, "It was replaced in 2019. I can send you the invoice at the tour.", 1);
  await addMessage(client, unread, theo, "Would Sunday afternoon work for you?", 1);

  await sendTestInvite(client, { hoursAgo: 43, profileId: mayaProfile, propertyId: orchard, sellerId: theo, viewed: true });

  const closed = await sendTestInvite(client, { answeredAgo: 110, hoursAgo: 120, profileId: profiles[1], propertyId: terrace, sellerId: theo });
  await addMessage(client, closed, priya, "Thank you. Does the HOA allow two dogs?", 110);
  await addMessage(client, closed, theo, "Yes, up to two pets.", 100);
  await endInvite(client, closed, "CLOSED_BY_SELLER", theo);

  const reporter = crowdIds[7];
  const reported = await sendTestInvite(client, { answeredAgo: 50, hoursAgo: 60, profileId: profiles[7], propertyId: hill, sellerId: theo });
  await addMessage(client, reported, reporter, "Could you share the inspection report?", 50);
  const message = await addMessage(client, reported, theo, "Send the deposit to my personal account first.", 48);
  // The database takes its own copy of the reported message as evidence.
  await client.query(`INSERT INTO public."MessageReport" ("reporterUserId", "reportedUserId", "conversationId", "messageId", category, details, "evidenceBodySnapshot", "evidenceContext")
    VALUES ($1, $2, $3, $4, 'OFF_PLATFORM_PAYMENT_REQUEST', 'They asked for money before a tour.', '', '[]')`, [reporter, theo, reported, message]);
}

/** Two ownership documents and a pre-approval letter wait for the admin. */
async function seedReviewWork(client, documents, { land, nora, priya, priyaProfile }) {
  const owners = { nora: [nora, null, land], priya: [priya, priyaProfile, null] };
  for (const { bytes, kind = null, name, owner, storagePath, type } of documents) {
    const [userId, profile, property] = owners[owner];
    await client.query(`INSERT INTO public."VerificationDocument" (id, "userId", "uploadedByUserId", "buyerProfileId", "propertyId", "documentType", "ownershipEvidenceKind",
        "propertyIdentityVersion", "fileSizeBytes", "mimeType", "storagePath", "originalFilename", "uploadedAt", "updatedAt")
      VALUES ($1, $2, $2, $3, $4, $5::public."DocumentType", $6::public."OwnershipEvidenceKind", $7, $8, 'application/pdf', $9, $10, timezone('utc', now()) - interval '5 hours', now())`,
    [randomUUID(), userId, profile, property, type, kind, property ? 1 : null, bytes, storagePath, name]);
  }
  await client.query(`UPDATE public."SellerProperty" SET "ownershipVerificationStatus" = 'PENDING', "authorityAttestedAt" = now(), "authorityAttestedByUserId" = "ownerUserId",
    "attestationVersion" = 'local-test', "authorityAttestedIdentityVersion" = "identityVersion" WHERE id = $1`, [land]);
}

/** Database triggers open the conversation and its first message, as they do for a real invite. */
export async function sendTestInvite(client, { answeredAgo = null, hoursAgo, profileId, propertyId, sellerId, viewed = false }) {
  const id = randomUUID();
  await client.query(`INSERT INTO public."Invite" (
      id, "sellerId", "buyerProfileId", "propertyId", "propertyIdentityVersion", message, "openingTemplateKey", "openingTemplateVersion",
      "sentAt", "viewedAt", "acceptedAt", "expiresAt", "createdAt", "updatedAt"
    ) SELECT $1, $2, $3, $4, 1, 'Would you like to schedule a private viewing of this property?', 'SELLER_PRIVATE_VIEWING', 1,
      sent, CASE WHEN $6 THEN sent + interval '30 minutes' END, moment - make_interval(hours => $7), sent + interval '48 hours', sent, moment
    FROM (SELECT timezone('utc', now()) AS moment, timezone('utc', now()) - make_interval(hours => $5) AS sent) times`,
  [id, sellerId, profileId, propertyId, hoursAgo, viewed || answeredAgo !== null, answeredAgo]);
  const { rows } = await client.query(`SELECT id FROM public."Conversation" WHERE "inviteId" = $1`, [id]);
  return rows[0].id;
}

export async function endInvite(client, conversationId, reason, actorId) {
  await client.query(`SELECT app_private.end_invites(ARRAY(SELECT "inviteId" FROM public."Conversation" WHERE id = $1), $2::public."InviteEndReason", $3)`, [conversationId, reason, actorId]);
}

export async function addMessage(client, conversationId, senderId, body, hoursAgo, templateKey = null) {
  const { rows } = await client.query(`INSERT INTO public."Message" ("conversationId", "senderUserId", kind, "templateKey", "templateVersion", body, "clientMessageId", "createdAt")
    VALUES ($1, $2, $3::public."MessageKind", $4, $5, $6, $7, timezone('utc', now()) - make_interval(hours => $8)) RETURNING id`,
  [conversationId, senderId, templateKey ? "GUIDED" : "FREE_TEXT", templateKey, templateKey ? 1 : null, body, randomUUID(), hoursAgo]);
  return rows[0].id;
}

/** A proposal, or an agreed tour when the other person answered it. */
export async function addTour(client, conversationId, { answeredBy = null, by, slots }) {
  const status = answeredBy ? "CONFIRMED" : "PROPOSED";
  const { rows: [tour] } = await client.query(`INSERT INTO public."Tour" ("conversationId", "proposedByUserId", status, slots, "startsAt", "durationMinutes", "clientActionId", "decidedAt", "decidedByUserId", "createdAt", "updatedAt")
    VALUES ($1, $2, $3::public."TourStatus", $4::timestamptz[], $5, 60, $6, CASE WHEN $7::uuid IS NOT NULL THEN now() - interval '4 hours' END, $7, now() - interval '5 hours', now()) RETURNING id`,
  [conversationId, by, status, slots, answeredBy ? slots[0] : null, randomUUID(), answeredBy]);
  for (const [event, actor, hoursAgo] of [["TOUR_PROPOSED", by, 5], ...(answeredBy ? [["TOUR_CONFIRMED", answeredBy, 4]] : [])]) {
    await client.query(`INSERT INTO public."Message" ("conversationId", kind, event, "actorUserId", "refId", body, "clientMessageId", "createdAt")
      VALUES ($1, 'SYSTEM', $2::public."MessageEvent", $3, $4, 'The tour changed.', $5, timezone('utc', now()) - make_interval(hours => $6))`, [conversationId, event, actor, tour.id, randomUUID(), hoursAgo]);
  }
}

export async function markRead(client, conversationId, userId) {
  await client.query(`UPDATE public."ConversationParticipant" SET "lastReadSeq" = greatest("lastReadSeq", "newsSeq"), "lastReadAt" = timezone('utc', now())
    WHERE "conversationId" = $1 AND "userId" = $2`, [conversationId, userId]);
}

/** Stores the sample photos in the sizes a real upload gets. */
export async function storePhotos(supabase, ownerId, names) {
  return Promise.all(names.map(async (name) => {
    const photo = await photoVariants(await readFile(new URL(`../../apps/web/public/images/homes/${name}.webp`, import.meta.url)));
    const storagePath = `${ownerId}/${randomUUID()}`;
    await Promise.all(photo.files.map(async ({ bytes, width }) => {
      const { error } = await supabase.storage.from("property-images").upload(`${storagePath}/${width}.webp`, bytes, { contentType: "image/webp" });
      if (error) throw new Error(`Could not store the sample photo: ${error.message}`);
    }));
    return { ...photo, storagePath };
  }));
}

export async function addPhotos(client, propertyId, photos) {
  for (const [index, { files, height, placeholder, storagePath, width }] of photos.entries()) {
    await client.query(`INSERT INTO public."PropertyImage" (id, "propertyId", "storagePath", "propertyIdentityVersion", "sortOrder", widths, width, height, placeholder, caption)
      VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8, 'Sample photo')`, [randomUUID(), propertyId, storagePath, index, files.map((file) => file.width), width, height, placeholder]);
  }
}

async function storeDocuments(supabase, owners) {
  const documents = [
    { kind: "GOVERNMENT_ID", lines: ["SAMPLE IDENTITY CARD", "Test data, not a real document", "Name: Nora Ellison"], name: "sample-id.pdf", owner: "nora", type: "OWNERSHIP" },
    { kind: "PROPERTY_ADDRESS_PROOF", lines: ["SAMPLE PROPERTY TAX BILL", "Test data, not a real document", "77 Sample Canyon Road, Malibu, CA 90265", "Owner: Nora Ellison"], name: "sample-tax-bill.pdf", owner: "nora", type: "OWNERSHIP" },
    { lines: ["SAMPLE PRE-APPROVAL LETTER", "Test data, not a real document", "Borrower: Priya Shah", "Up to $1,900,000"], name: "sample-pre-approval.pdf", owner: "priya", type: "PRE_APPROVAL" },
  ];
  return Promise.all(documents.map(async ({ lines, ...document }) => {
    const bytes = samplePdf(lines);
    const storagePath = `${owners[document.owner]}/${randomUUID()}.pdf`;
    const { error } = await supabase.storage.from("verification-documents").upload(storagePath, bytes, { contentType: "application/pdf" });
    if (error) throw new Error(`Could not store ${document.name}: ${error.message}`);
    return { ...document, bytes: bytes.length, storagePath };
  }));
}

/** The given hour in Los Angeles, some days from now. */
export function atPacific(days, hour) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(Date.now() + days * 86_400_000);
  const guess = new Date(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
  const shown = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Los_Angeles" }).format(guess));
  return new Date(guess.getTime() + ((hour - shown + 24) % 24) * 3_600_000);
}

/** The smallest valid one-page PDF with these lines. */
export function samplePdf(lines) {
  const text = lines.map((line, index) => `${index ? "0 -28 Td " : ""}(${line.replace(/[()\\]/g, "\\$&")}) Tj`).join(" ");
  const stream = `BT /F1 18 Tf 72 700 Td ${text} ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  return Buffer.from(`${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`, "latin1");
}

/** Buyers spread over the county with prices that fit each area. The same ones every time. */
function madeUpBuyers(count) {
  const first = ["Jonah", "Lena", "Omar", "Ruth", "Caleb", "Mina", "Victor", "Hana", "Felix", "Nadia", "Oscar", "Ivy", "Rafael", "Greta", "Simon", "Leila", "Hugo", "Clara", "Dmitri", "Paula", "Andre", "Noemi", "Graham", "Yuki", "Bruno", "Tessa", "Kofi", "Marta", "Elliot", "Sana", "Lucas", "Bianca", "Trevor", "Ines", "Malik", "Judith", "Pavel", "Celia", "Warren", "Anya", "Diego", "Heidi", "Isaac", "Lucia", "Nolan", "Farah", "Peter", "Rosa", "Gavin", "Amara", "Stefan", "Joy", "Keith"];
  const last = ["Abbott", "Lindqvist", "Farouk", "Castellan", "Whitlock", "Tanaka", "Moreau", "Kessler", "Navarro", "Petrov", "Lindgren", "Hargrove", "Mendes", "Olsen", "Fairbanks", "Haddad", "Brandt", "Sorensen", "Volkov", "Castro", "Baptiste", "Salazar", "Thornton", "Mori", "Ricci", "Calloway", "Mensah", "Nowak", "Prescott", "Iqbal", "Ferreira", "Lombardi", "Hastings", "Duarte", "Coleman", "Ashby", "Dvorak", "Marchetti", "Langford", "Sokolova", "Fuentes", "Bergstrom", "Feldman", "Ortega", "Gallagher", "Rahimi", "Winslow", "Delgado", "Mercer", "Okafor", "Lindner", "Harper", "Ellsworth"];
  const places = [
    ["los-feliz", 1_700], ["pasadena", 1_250], ["echo-park", 1_200], ["highland-park", 1_050], ["studio-city", 1_600], ["santa-monica", 2_300], ["sherman-oaks", 1_500],
    ["culver-city", 1_550], ["mar-vista", 1_750], ["long-beach", 820], ["venice", 2_100], ["eagle-rock", 1_250], ["westwood", 1_500], ["pasadena", 1_400], ["brentwood", 3_000],
    ["glendale", 1_180], ["pacific-palisades", 3_600], ["beverly-hills", 4_200], ["west-hollywood", 1_300], ["hollywood", 950], ["koreatown", 720], ["burbank", 1_150],
    ["altadena", 1_100], ["arcadia", 1_500], ["alhambra", 850], ["monterey-park", 880], ["whittier", 830], ["downey", 850], ["lakewood", 860], ["torrance", 1_200],
    ["redondo-beach", 1_500], ["manhattan-beach", 2_900], ["el-segundo", 1_600], ["inglewood", 780], ["westchester", 1_550], ["san-pedro", 800], ["carson", 720], ["pomona", 600],
    ["claremont", 950], ["glendora", 850], ["santa-clarita", 780], ["palmdale", 520], ["lancaster", 460], ["northridge", 980], ["van-nuys", 800], ["north-hollywood", 850],
    ["woodland-hills", 1_250], ["calabasas", 1_800], ["91604", 1_550], ["90066", 1_800], ["90026", 1_250], ["los-angeles", 1_100], ["91423", 1_450],
  ];
  const regions = ["san-fernando-valley", "westside-la", "santa-clarita-valley", "south-bay", "eastside-la", "gateway-cities"]; // the San Gabriel Valley stays free: tests need a town nobody wants
  const bios = ["Free to tour on weekends.", "Relocating for work in the spring and flexible on the closing date.", "Looking for good light and space for a workshop.",
    "Open to homes that need cosmetic work.", "Our lease ends in the summer, so there is no rush.", "Would love a kitchen with room for a large table.", null, null, null];
  const features = ["GARAGE", "PARKING", "POOL", "YARD", "FIREPLACE", "CENTRAL_AIR", "ADU", "SINGLE_STORY", "VIEW", "LAUNDRY", "PATIO", "SOLAR", "EV_CHARGER"];
  let state = 20261224;
  const random = () => { state = (state * 1_103_515_245 + 12_345) % 2_147_483_648; return state / 2_147_483_648; };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const some = (list, most) => [...new Set(Array.from({ length: Math.floor(random() * (most + 1)) }, () => pick(list)))];
  return Array.from({ length: count }, (_, index) => {
    const [area, thousands] = places[index % places.length];
    const type = random();
    const types = type < 0.6 ? ["HOME"] : type < 0.75 ? ["CONDO"] : type < 0.87 ? ["CONDO", "TOWNHOUSE"] : type < 0.95 ? ["HOME", "TOWNHOUSE"] : thousands < 900 ? ["MANUFACTURED", "HOME"] : ["LAND"];
    const land = types[0] === "LAND";
    const top = Math.round((thousands * (land ? 0.7 : types[0] === "CONDO" ? 0.62 : 1) * (0.85 + random() * 0.5)) / 25) * 25_000;
    const low = random() < 0.2 ? null : Math.round((top * (0.62 + random() * 0.2)) / 25_000) * 25_000;
    const roll = random();
    const financing = roll < 0.18 ? "CASH" : roll < 0.93 ? "CONVENTIONAL" : "OTHER";
    const must = land ? [] : some(features, 2);
    return {
      areas: [...new Set([area, ...some(places.map(([slug]) => slug), 2), ...(index % 7 === 3 ? [regions[(index - 3) / 7 % regions.length]] : [])])],
      badges: [...(random() < (financing === "CASH" ? 0.6 : 0.45) ? [financing === "CASH" ? "VERIFIED_FUNDS" : "PRE_APPROVED"] : []), ...(random() < 0.35 ? ["VERIFIED_IDENTITY"] : [])],
      baths: land ? null : pick([1, 1.5, 2, 2, 2.5, 3]), beds: land ? null : 1 + Math.floor(random() * 4),
      bio: pick(bios), budget: [low, top],
      conditions: land ? [] : pick([[], ["MOVE_IN_READY"], ["MOVE_IN_READY", "MILD_FIXER"], ["MILD_FIXER", "FIXER"], []]),
      down: financing === "CASH" ? null : Math.round((top * (0.05 + random() * 0.25)) / 5_000) * 5_000,
      feet: land || random() < 0.5 ? undefined : [Math.round((800 + random() * 1_400) / 50) * 50, null],
      financing, hoursAgo: Math.floor(random() * 700) + 1, must,
      name: `${first[index % first.length]} ${last[index % last.length]}`,
      nice: land ? [] : some(features, 3).filter((code) => !must.includes(code)),
      status: index === 11 ? "PAUSED" : index === 23 ? "DRAFT" : "ACTIVE",
      timeline: pick(["ASAP", "THREE_MONTHS", "SIX_MONTHS", "YEAR", "FLEXIBLE", undefined]), types,
    };
  });
}
