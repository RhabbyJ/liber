-- Rebuild the domain model so that every rule and every fact lives in one place.
--
-- What changes, in short:
--   * A buyer is one row (BuyerProfile). Its wishes are typed lists, it can name up to five areas and
--     several home types, and "paused", "hidden by an admin" and "account suspended" are separate facts.
--   * An invite stores what happened and when (sent, viewed, accepted, ended and why). Whether two people
--     may deal now is answered by one view, app_private.deals. Losing an approval puts a deal on hold;
--     only an ending ends it.
--   * Conversations number their lines, so unread counts, paging and read markers use one number.
--   * Tours are proposals with up to three times. An agreed time stands until a new one is accepted.
--   * A letter of intent can be tried again after it closed.
--   * A home's identity is its normalised address. Capital letters, "St" for "Street" or a unit written
--     differently no longer cancel its verification.
--   * Areas have indexed shapes and stored overlaps, so a city, its ZIP codes and its neighborhoods match. Regions such as the South
--     Bay are areas too, and every place knows the names people use for it.
--   * Decisions are kept instead of overwritten, and live state no longer hides in the audit log.
--   * Browsers reach nothing in the database at all. Live updates are one private topic per person, ids only.
--
-- The old application cannot run on this schema. Run this right before the code that needs it goes live.
-- Existing rows are moved, not dropped. Lost are only: places that were wished for as free text, a wish or a kind of financing
-- in words that are not on the fixed lists, a price or budget under $10,000 (nearly always 0), the lower end of a down payment and
-- the one of a cash buyer, the time zone of a tour, what a description has beyond 2,000 characters, and which boxes a reviewer ticked
-- on a paper: it could only be approved with all of them. A published profile without a budget, a home type or an open place becomes a
-- draft. A home whose seller never confirmed its present address has to be verified again, and so has the second of two homes that were
-- approved for one address. A row that breaks one of the new rules, such as two homes at one address that both showed papers, or a
-- county that has other open places than this file knows, stops the file with an error, and then nothing has changed.

BEGIN;
-- This closes most tables until it is done, which takes ten seconds here and more on a small server. Should something else hold one of
-- them, it gives up instead of making everybody wait behind it.
SET LOCAL lock_timeout = '10s';
-- Supabase stops any statement after two minutes unless told otherwise. The regions are one statement.
SET LOCAL statement_timeout = 0;

-- Deferred checks would leave pending events that block ALTER TABLE further down.
SET CONSTRAINTS ALL IMMEDIATE;

------------------------------------------------------------------------------------------------------
-- 1. Take the old behaviour out of the way.
------------------------------------------------------------------------------------------------------

DROP TRIGGER messaging_user_eligibility_loss ON public."User";
DROP TRIGGER messaging_seller_access_loss ON public."SellerAccess";
DROP TRIGGER buyer_profile_active_criteria_check ON public."BuyerProfile";
DROP TRIGGER buyer_profile_active_service_area_check ON public."BuyerProfile";
DROP TRIGGER conversation_buyer_participant_follows_owner ON public."BuyerProfile";
DROP TRIGGER messaging_buyer_visibility_loss ON public."BuyerProfile";
DROP TRIGGER buyer_criteria_active_profile_check ON public."BuyerCriteria";
DROP TRIGGER buyer_desired_service_area_active_profile_check ON public.buyer_desired_service_areas;
DROP TRIGGER messaging_property_eligibility ON public."SellerProperty";
DROP TRIGGER messaging_property_identity_invalidation ON public."SellerProperty";
DROP TRIGGER seller_property_identity_lifecycle ON public."SellerProperty";
DROP TRIGGER before_invite_insert_enforce_rules ON public."Invite";
DROP TRIGGER conversation_participants_follow_invite ON public."Invite";
DROP TRIGGER invite_conversation_lifecycle ON public."Invite";
DROP TRIGGER invite_creates_conversation ON public."Invite";
DROP TRIGGER invite_terminal_email_cancellation ON public."Invite";
DROP TRIGGER conversation_participants_from_invite ON public."Conversation";
DROP TRIGGER conversation_participant_cardinality ON public."ConversationParticipant";
DROP TRIGGER conversation_participant_read_marker ON public."ConversationParticipant";
DROP TRIGGER message_buyer_reply_activation ON public."Message";
DROP TRIGGER message_identifier_broadcast ON public."Message";
DROP TRIGGER message_insert_authorization ON public."Message";
DROP TRIGGER message_moderation_broadcast ON public."Message";
DROP TRIGGER user_block_closes_conversations ON public."UserBlock";
DROP TRIGGER user_block_immutable ON public."UserBlock";
DROP TRIGGER loi_event_broadcast ON public."LoiEvent";
ALTER TABLE public."Conversation" DISABLE TRIGGER conversation_updated_at;

DROP POLICY "Active participants can receive conversation broadcasts" ON realtime.messages;
DROP POLICY "Authorized users can read private property images" ON storage.objects;
-- Uploads use signed addresses that the server issues for one session, so no browser needs a right here.
DROP POLICY "Active users can upload authorized session objects" ON storage.objects;
-- Liber shows no photos of people anymore. Whatever still lies in their old bucket opens for nobody, and nothing is deleted.
UPDATE storage.buckets SET public = false WHERE id = 'profile-photos';
DROP POLICY "Active markets are public metadata" ON public.markets;
DROP POLICY "Active service areas in active markets are public metadata" ON public.service_areas;
DROP POLICY "Reviewed relationships in active markets are public metadata" ON public.service_area_relationships;

DROP FUNCTION app_private.activate_conversation_from_buyer_reply();
DROP FUNCTION app_private.apply_user_block();
DROP FUNCTION app_private.broadcast_loi_identifier();
DROP FUNCTION app_private.broadcast_message_identifier();
DROP FUNCTION app_private.can_join_conversation_topic(text);
DROP FUNCTION app_private.can_join_loi_topic(text);
DROP FUNCTION app_private.can_read_property_image(text, uuid);
DROP FUNCTION app_private.can_upload_session_object(text, text, uuid);
DROP FUNCTION app_private.cancel_terminal_invite_email();
DROP FUNCTION app_private.close_buyer_conversations_on_visibility_loss();
DROP FUNCTION app_private.close_ineligible_property_conversations();
DROP FUNCTION app_private.close_seller_conversations_on_access_loss();
DROP FUNCTION app_private.close_user_conversations_on_eligibility_loss();
DROP FUNCTION app_private.consume_rate_limit(text, integer, integer);
DROP FUNCTION app_private.create_invite_conversation();
DROP FUNCTION app_private.enforce_active_buyer_criteria();
DROP FUNCTION app_private.enforce_invite_rules();
DROP FUNCTION app_private.enforce_message_insert();
DROP FUNCTION app_private.expire_operational_rows();
DROP FUNCTION app_private.invalidate_property_conversations();
DROP FUNCTION app_private.close_conversation(uuid, public."ConversationClosedReason", text, text);
DROP FUNCTION app_private.is_active_app_user(uuid);
DROP FUNCTION app_private.is_invite_deliverable(text);
DROP FUNCTION app_private.is_invite_property_access_valid(text, uuid);
DROP FUNCTION app_private.messaging_property_snapshot(text);
DROP FUNCTION app_private.owns_property(text);
DROP FUNCTION app_private.preserve_user_block();
DROP FUNCTION app_private.property_identity_lifecycle();
DROP FUNCTION app_private.sync_invite_conversation_lifecycle();
DROP FUNCTION app_private.validate_participant_read_marker();

-- Left behind in the live database by early hand-made changes. A new database never had these.
ALTER TABLE public."Invite" ALTER COLUMN "expiresAt" DROP DEFAULT;
ALTER TABLE public."Invite" DROP CONSTRAINT IF EXISTS "Invite_expiresAt_after_sentAt_check";
DROP TRIGGER IF EXISTS buyer_criteria_immutable_profile ON public."BuyerCriteria";
DROP FUNCTION IF EXISTS app_private.prevent_buyer_criteria_profile_update();
DROP FUNCTION IF EXISTS app_private.is_active_user();

------------------------------------------------------------------------------------------------------
-- 2. Types.
------------------------------------------------------------------------------------------------------

CREATE TYPE public."BuyerProfileStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED');
CREATE TYPE public."Financing" AS ENUM ('CASH', 'CONVENTIONAL', 'OTHER');
CREATE TYPE public."BuyingTimeline" AS ENUM ('ASAP', 'THREE_MONTHS', 'SIX_MONTHS', 'YEAR', 'FLEXIBLE');
CREATE TYPE public."HomeCondition" AS ENUM ('MOVE_IN_READY', 'MILD_FIXER', 'FIXER');
CREATE TYPE public."InviteEndReason" AS ENUM ('DECLINED', 'EXPIRED', 'WITHDRAWN', 'CLOSED_BY_BUYER', 'CLOSED_BY_SELLER',
  'BLOCKED', 'HOME_CHANGED', 'HOME_ARCHIVED', 'ADMIN', 'UNAVAILABLE');
CREATE TYPE public."MessageEvent" AS ENUM ('INVITE_ACCEPTED', 'DEAL_ENDED', 'TOUR_PROPOSED', 'TOUR_CONFIRMED', 'TOUR_DECLINED',
  'TOUR_CANCELLED', 'LOI_SUBMITTED', 'LOI_COUNTERED', 'LOI_CORRECTED', 'LOI_AGREED', 'LOI_DECLINED', 'LOI_WITHDRAWN', 'LOI_EXPIRED', 'PRICE_CHANGED');
CREATE TYPE public."TourStatus" AS ENUM ('PROPOSED', 'CONFIRMED', 'DECLINED', 'CANCELLED', 'REPLACED', 'DONE');
CREATE TYPE public."AlertFrequency" AS ENUM ('OFF', 'DAILY', 'INSTANT');

-- WITHDRAWN is new. A value that is only added to a type could not be used in this file.
DROP TRIGGER verification_document_badge_revocation ON public."VerificationDocument";
ALTER TYPE public."DocumentStatus" RENAME TO "DocumentStatusOld";
CREATE TYPE public."DocumentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');
ALTER TABLE public."VerificationDocument" ALTER COLUMN "reviewStatus" DROP DEFAULT;
ALTER TABLE public."VerificationDocument" ALTER COLUMN "reviewStatus" TYPE public."DocumentStatus" USING "reviewStatus"::text::public."DocumentStatus";
ALTER TABLE public."VerificationDocument" ALTER COLUMN "reviewStatus" SET DEFAULT 'PENDING';
DROP TYPE public."DocumentStatusOld";

-- Values that nothing ever granted go. A row that still used one would stop here.
ALTER TYPE public."BadgeType" RENAME TO "BadgeTypeOld";
CREATE TYPE public."BadgeType" AS ENUM ('PRE_APPROVED', 'VERIFIED_FUNDS', 'VERIFIED_IDENTITY');
ALTER TABLE public."BuyerBadge" ALTER COLUMN "badgeType" TYPE public."BadgeType" USING "badgeType"::text::public."BadgeType";
DROP TYPE public."BadgeTypeOld";

ALTER TYPE public."BadgeStatus" RENAME TO "BadgeStatusOld";
CREATE TYPE public."BadgeStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
ALTER TABLE public."BuyerBadge" ALTER COLUMN status DROP DEFAULT;
ALTER TABLE public."BuyerBadge" ALTER COLUMN status TYPE public."BadgeStatus" USING status::text::public."BadgeStatus";
ALTER TABLE public."BuyerBadge" ALTER COLUMN status SET DEFAULT 'ACTIVE';
DROP TYPE public."BadgeStatusOld";

------------------------------------------------------------------------------------------------------
-- 3. People.
------------------------------------------------------------------------------------------------------

ALTER TABLE public."User"
  ADD COLUMN "suspendedByUserId" uuid,
  ADD COLUMN "suspendedReason" text,
  ADD COLUMN "lastActiveAt" timestamp(3),
  ADD CONSTRAINT "User_suspendedByUserId_fkey" FOREIGN KEY ("suspendedByUserId") REFERENCES public."User"(id) ON DELETE SET NULL ON UPDATE RESTRICT;
-- Until now only Supabase remembered when somebody was last here.
UPDATE public."User" person SET "lastActiveAt" = timezone('utc', account.last_sign_in_at) FROM auth.users account WHERE account.id = person.id;
UPDATE public."User" SET "suspendedAt" = "updatedAt" WHERE status = 'SUSPENDED' AND "suspendedAt" IS NULL;
UPDATE public."User" SET "suspendedAt" = NULL WHERE status <> 'SUSPENDED' AND "suspendedAt" IS NOT NULL;
-- Suspending somebody also took their access as a seller and their homes away. Now the account alone holds them back, and restoring it gives both back.
UPDATE public."User" person SET "suspendedByUserId" = done."actorUserId", "suspendedReason" = done.metadata ->> 'reason'
FROM (SELECT DISTINCT ON ("targetId") * FROM public."AdminAuditLog" WHERE action = 'suspend_user' ORDER BY "targetId", "createdAt" DESC, id DESC) done
WHERE done."targetId" = person.id::text AND person.status = 'SUSPENDED';
UPDATE public."SellerAccess" access SET status = (CASE done.metadata ->> 'previousSellerAccessStatus' WHEN 'APPROVED' THEN 'APPROVED' ELSE 'PENDING' END)::public."SellerAccessStatus"
FROM (SELECT DISTINCT ON ("targetId") * FROM public."AdminAuditLog" WHERE action = 'suspend_user' ORDER BY "targetId", "createdAt" DESC, id DESC) done
JOIN public."User" person ON person.id::text = done."targetId" AND person.status = 'SUSPENDED'
WHERE access."userId" = person.id AND access.status = 'SUSPENDED' AND done.metadata ->> 'previousSellerAccessStatus' IS DISTINCT FROM 'SUSPENDED';
ALTER TABLE public."User" ADD CONSTRAINT "User_suspension_check" CHECK ((status = 'SUSPENDED') = ("suspendedAt" IS NOT NULL));
CREATE INDEX "User_suspendedByUserId_idx" ON public."User" ("suspendedByUserId");

CREATE TABLE public."NotificationPreference" (
  "userId" uuid NOT NULL,
  "emailInvites" boolean NOT NULL DEFAULT true,
  "emailMessages" boolean NOT NULL DEFAULT true,
  "emailTours" boolean NOT NULL DEFAULT true,
  "emailLetters" boolean NOT NULL DEFAULT true,
  "emailSearches" boolean NOT NULL DEFAULT true,
  "emailAccount" boolean NOT NULL DEFAULT true,
  "emailAdmin" boolean NOT NULL DEFAULT true,
  "updatedAt" timestamptz(3) NOT NULL,
  CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT
);

ALTER TABLE public."SellerAccess" ADD COLUMN reason text;

------------------------------------------------------------------------------------------------------
-- 4. Buyers: one row, typed wishes, up to five areas.
------------------------------------------------------------------------------------------------------

ALTER TABLE public."BuyerProfile"
  ADD COLUMN status public."BuyerProfileStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "publishedAt" timestamp(3),
  ADD COLUMN "pausedAt" timestamp(3),
  ADD COLUMN "criteriaChangedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "hiddenAt" timestamp(3),
  ADD COLUMN "hiddenByUserId" uuid,
  ADD COLUMN "hiddenReason" text,
  ADD COLUMN "hiddenAs" jsonb,
  ADD COLUMN financing public."Financing",
  ADD COLUMN timeline public."BuyingTimeline",
  ADD COLUMN "downPayment" numeric(12, 2),
  ADD COLUMN "homeTypes" public."PropertySubtype"[] NOT NULL DEFAULT ARRAY[]::public."PropertySubtype"[],
  ADD COLUMN "bedroomsMin" integer,
  ADD COLUMN "bathroomsMin" numeric(3, 1),
  ADD COLUMN "squareFeetMin" integer,
  ADD COLUMN "squareFeetMax" integer,
  ADD COLUMN "lotSizeMin" integer,
  ADD COLUMN "lotSizeMax" integer,
  ADD COLUMN "yearBuiltMin" integer,
  ADD COLUMN conditions public."HomeCondition"[] NOT NULL DEFAULT ARRAY[]::public."HomeCondition"[],
  ADD COLUMN "mustHaves" text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN "niceToHaves" text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD CONSTRAINT "BuyerProfile_hiddenByUserId_fkey" FOREIGN KEY ("hiddenByUserId") REFERENCES public."User"(id) ON DELETE SET NULL ON UPDATE RESTRICT;

UPDATE public."BuyerProfile" profile SET
  status = (CASE was.visibility WHEN 'ACTIVE' THEN 'ACTIVE' WHEN 'SUSPENDED' THEN 'PAUSED' ELSE 'DRAFT' END)::public."BuyerProfileStatus",
  "pausedAt" = CASE WHEN was.visibility = 'SUSPENDED' THEN "updatedAt" END,
  "publishedAt" = CASE WHEN was.visibility IN ('ACTIVE', 'SUSPENDED') THEN "createdAt" END,
  "criteriaChangedAt" = "updatedAt",
  "lastRefreshedAt" = coalesce("lastRefreshedAt", "updatedAt"),
  "hiddenAt" = CASE WHEN "visibilityStatus" = 'HIDDEN' OR was.hidden THEN "updatedAt" END,
  "hiddenByUserId" = was."hiddenBy",
  "hiddenReason" = was.reason,
  financing = (CASE "buyerType" WHEN 'Cash' THEN 'CASH' WHEN 'Conventional financing' THEN 'CONVENTIONAL' WHEN 'Other' THEN 'OTHER' END)::public."Financing",
  -- A cash buyer pays the whole price, so a separate down payment says nothing.
  "downPayment" = CASE WHEN "buyerType" IS DISTINCT FROM 'Cash' THEN coalesce("downPaymentMax", "downPaymentMin") END
FROM (
  -- What a hidden profile was before stands only in the log. Showing it again must not publish what its buyer had not published.
  SELECT one.id, hiding.id IS NOT NULL AS hidden, hiding."actorUserId" AS "hiddenBy", hiding.metadata ->> 'reason' AS reason,
    CASE WHEN one."visibilityStatus" = 'HIDDEN' THEN hiding.metadata ->> 'previousVisibility' ELSE one."visibilityStatus"::text END AS visibility
  FROM public."BuyerProfile" one
  -- Until October 2026 suspending an account overwrote HIDDEN. Then the last word on the profile in the log still counts.
  LEFT JOIN (
    SELECT DISTINCT ON ("targetId") * FROM public."AdminAuditLog" WHERE action IN ('hide_buyer_profile', 'unhide_buyer_profile') ORDER BY "targetId", "createdAt" DESC, id DESC
  ) hiding ON one."visibilityStatus" IN ('HIDDEN', 'SUSPENDED') AND hiding."targetId" = one.id AND hiding.action = 'hide_buyer_profile'
) was
WHERE was.id = profile.id;

UPDATE public."BuyerProfile" profile SET
  "budgetMin" = coalesce(profile."budgetMin", criteria."priceMin"),
  "budgetMax" = coalesce(profile."budgetMax", criteria."priceMax"),
  "homeTypes" = ARRAY[criteria."propertySubtype"],
  "bedroomsMin" = criteria."bedroomsMin",
  "bathroomsMin" = criteria."bathroomsMin",
  "squareFeetMin" = criteria."squareFeetMin",
  "squareFeetMax" = criteria."squareFeetMax",
  "lotSizeMin" = criteria."lotSizeMin",
  "lotSizeMax" = criteria."lotSizeMax",
  "yearBuiltMin" = criteria."yearBuiltMin",
  conditions = CASE criteria.condition
    WHEN 'Move-in ready' THEN ARRAY['MOVE_IN_READY']::public."HomeCondition"[]
    WHEN 'Mild fixer' THEN ARRAY['MILD_FIXER']::public."HomeCondition"[]
    WHEN 'Fixer' THEN ARRAY['FIXER']::public."HomeCondition"[]
    ELSE ARRAY[]::public."HomeCondition"[] END,
  "niceToHaves" = ARRAY(
    SELECT DISTINCT upper(btrim(feature)) FROM unnest(criteria.features) AS feature
    WHERE upper(btrim(feature)) IN ('ADU', 'GARAGE', 'PARKING', 'POOL', 'YARD') ORDER BY 1)
FROM public."BuyerCriteria" criteria
WHERE criteria."buyerProfileId" = profile.id;

-- "From $0" says nothing, and nobody can enter so little.
UPDATE public."BuyerProfile" SET "budgetMin" = NULL WHERE "budgetMin" < 10000;
UPDATE public."BuyerProfile" SET "budgetMax" = NULL WHERE "budgetMax" < 10000;

-- Sellers search by budget, home type and place. A profile without them goes back to being a draft, and a suspended one never was more.
UPDATE public."BuyerProfile" profile SET status = 'DRAFT', "pausedAt" = NULL, "publishedAt" = CASE WHEN status = 'ACTIVE' THEN "publishedAt" END
WHERE status <> 'DRAFT' AND ("budgetMax" IS NULL OR cardinality("homeTypes") = 0 OR NOT EXISTS (
  SELECT 1 FROM public.buyer_desired_service_areas wanted
  JOIN public.service_areas area ON area.id = wanted.service_area_id AND area.active
  JOIN public.markets market ON market.id = area.market_id AND market.active
  WHERE wanted.buyer_profile_id = profile.id));

ALTER TABLE public."BuyerProfile"
  DROP COLUMN "displayName",
  DROP COLUMN "buyerType",
  DROP COLUMN "buyingPurpose",
  DROP COLUMN "desiredLocationText",
  DROP COLUMN "desiredCity",
  DROP COLUMN "desiredNeighborhood",
  DROP COLUMN "desiredPostalCode",
  DROP COLUMN "desiredState",
  DROP COLUMN "desiredLat",
  DROP COLUMN "desiredLng",
  DROP COLUMN "downPaymentMin",
  DROP COLUMN "downPaymentMax",
  DROP COLUMN "visibilityStatus",
  DROP COLUMN "profileCompleteness",
  ALTER COLUMN "lastRefreshedAt" SET DEFAULT CURRENT_TIMESTAMP,
  ALTER COLUMN "lastRefreshedAt" SET NOT NULL,
  DROP CONSTRAINT "BuyerProfile_budget_range_check",
  ADD CONSTRAINT "BuyerProfile_active_complete_check" CHECK (status <> 'ACTIVE' OR ("budgetMax" IS NOT NULL AND cardinality("homeTypes") > 0)),
  ADD CONSTRAINT "BuyerProfile_hidden_check" CHECK ("hiddenAt" IS NOT NULL OR ("hiddenByUserId" IS NULL AND "hiddenReason" IS NULL AND "hiddenAs" IS NULL)),
  ADD CONSTRAINT "BuyerProfile_ranges_check" CHECK (
    ("budgetMin" IS NULL OR "budgetMin" >= 0) AND ("budgetMin" IS NULL OR "budgetMax" IS NULL OR "budgetMin" <= "budgetMax")
    AND ("downPayment" IS NULL OR "downPayment" >= 0)
    AND ("squareFeetMin" IS NULL OR "squareFeetMax" IS NULL OR "squareFeetMin" <= "squareFeetMax")
    AND ("lotSizeMin" IS NULL OR "lotSizeMax" IS NULL OR "lotSizeMin" <= "lotSizeMax"));
DROP INDEX IF EXISTS public."BuyerProfile_budgetMin_budgetMax_idx";
CREATE INDEX "BuyerProfile_hiddenByUserId_idx" ON public."BuyerProfile" ("hiddenByUserId");
-- Finds the few who are new or changed since a day, for alerts.
CREATE INDEX "BuyerProfile_changed_idx" ON public."BuyerProfile" ((greatest("criteriaChangedAt", "publishedAt"))) WHERE status = 'ACTIVE' AND "hiddenAt" IS NULL;

DROP TABLE public."BuyerCriteria";
DROP TABLE public.service_area_migration_quarantine;
DROP FUNCTION app_private.preserve_service_area_quarantine_audit();
DROP TYPE public."BuyerVisibilityStatus";
DROP TYPE public."PropertyCategory";

ALTER TABLE public.buyer_desired_service_areas
  DROP CONSTRAINT buyer_desired_service_areas_primary_check,
  DROP CONSTRAINT buyer_desired_service_areas_selected_source_check,
  DROP CONSTRAINT buyer_desired_service_areas_buyer_profile_id_key,
  DROP COLUMN source,
  DROP COLUMN is_primary,
  ADD COLUMN position smallint NOT NULL DEFAULT 0,
  ADD CONSTRAINT buyer_desired_service_areas_position_check CHECK (position BETWEEN 0 AND 4);
CREATE UNIQUE INDEX buyer_desired_service_areas_buyer_profile_id_position_key ON public.buyer_desired_service_areas (buyer_profile_id, position);
DROP TYPE public."BuyerDesiredServiceAreaSource";

-- Badges keep their history: one row per grant, one ACTIVE row per type.
ALTER TABLE public."BuyerBadge"
  ADD COLUMN "isTest" boolean NOT NULL DEFAULT false,
  ADD COLUMN "endedAt" timestamp(3),
  ADD COLUMN "endedByUserId" uuid,
  ADD COLUMN "endedReason" text,
  ADD COLUMN "coversBudget" numeric(12, 2),
  ADD CONSTRAINT "BuyerBadge_covers_check" CHECK ("coversBudget" IS NULL OR ("coversBudget" > 0 AND "badgeType" <> 'VERIFIED_IDENTITY')),
  ADD CONSTRAINT "BuyerBadge_endedByUserId_fkey" FOREIGN KEY ("endedByUserId") REFERENCES public."User"(id) ON DELETE SET NULL ON UPDATE RESTRICT;
UPDATE public."BuyerBadge" SET "endedAt" = "updatedAt" WHERE status <> 'ACTIVE';
-- Nobody wrote down how much a paper covers. What its buyer wants to spend today is taken for it: from now on a higher budget needs a new paper.
UPDATE public."BuyerBadge" badge SET "coversBudget" = profile."budgetMax" FROM public."BuyerProfile" profile
WHERE profile.id = badge."buyerProfileId" AND badge.status = 'ACTIVE' AND badge."badgeType" <> 'VERIFIED_IDENTITY';
ALTER TABLE public."BuyerBadge" ADD CONSTRAINT "BuyerBadge_ended_check" CHECK ((status = 'ACTIVE') = ("endedAt" IS NULL));
DROP INDEX public."BuyerBadge_buyerProfileId_badgeType_key";
DROP INDEX public."BuyerBadge_buyerProfileId_idx";
DROP INDEX public."BuyerBadge_badgeType_status_idx";
DROP INDEX public."BuyerBadge_expiresAt_idx";
CREATE UNIQUE INDEX "BuyerBadge_active_key" ON public."BuyerBadge" ("buyerProfileId", "badgeType") WHERE status = 'ACTIVE';
CREATE INDEX "BuyerBadge_buyerProfileId_badgeType_idx" ON public."BuyerBadge" ("buyerProfileId", "badgeType");
CREATE INDEX "BuyerBadge_endedByUserId_idx" ON public."BuyerBadge" ("endedByUserId");

------------------------------------------------------------------------------------------------------
-- 5. Homes: exact facts, and one key per real address.
------------------------------------------------------------------------------------------------------

-- Upper case, no accents, no punctuation, single spaces. Accents that a Mac writes as signs of their own count as well, and
-- "1234½" is the house behind 1234.
CREATE FUNCTION app_private.plain_words(value text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO ''
AS $$
  SELECT btrim(regexp_replace(upper(translate(normalize(replace(replace(replace(value, '¼', ' 1/4'), '½', ' 1/2'), '¾', ' 3/4'), NFC),
    'áàâäãåéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ.''’‘',
    'aaaaaaeeeeiiiiooooouuuuncAAAAAAEEEEIIIIOOOOOUUUUNC')), '[^A-Z0-9]+', ' ', 'g'));
$$;

-- "1248 Sample Grove Avenue, Unit 4" and "1248 SAMPLE GROVE AVE #4" are the same home. The ZIP code
-- decides the place when there is one, because one ZIP code can go by several city names.
CREATE FUNCTION app_private.address_key(line1 text, line2 text, city text, state text, zip text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO ''
AS $$
  SELECT street.line || '|' || coalesce(substring(zip FROM '\d{5}'), app_private.plain_words(concat_ws(' ', city, state)))
  FROM (
    SELECT string_agg(CASE word
      WHEN 'AVENUE' THEN 'AVE' WHEN 'AV' THEN 'AVE' WHEN 'BOULEVARD' THEN 'BLVD' WHEN 'CIRCLE' THEN 'CIR' WHEN 'COURT' THEN 'CT'
      WHEN 'DRIVE' THEN 'DR' WHEN 'HIGHWAY' THEN 'HWY' WHEN 'LANE' THEN 'LN' WHEN 'PARKWAY' THEN 'PKWY' WHEN 'PLACE' THEN 'PL'
      WHEN 'ROAD' THEN 'RD' WHEN 'SQUARE' THEN 'SQ' WHEN 'STREET' THEN 'ST' WHEN 'TERRACE' THEN 'TER' WHEN 'TRAIL' THEN 'TRL'
      WHEN 'NORTH' THEN 'N' WHEN 'SOUTH' THEN 'S' WHEN 'EAST' THEN 'E' WHEN 'WEST' THEN 'W'
      WHEN 'NORTHEAST' THEN 'NE' WHEN 'NORTHWEST' THEN 'NW' WHEN 'SOUTHEAST' THEN 'SE' WHEN 'SOUTHWEST' THEN 'SW'
      WHEN 'SAINT' THEN 'ST' WHEN 'FIRST' THEN '1ST' WHEN 'SECOND' THEN '2ND' WHEN 'THIRD' THEN '3RD' WHEN 'FOURTH' THEN '4TH' WHEN 'FIFTH' THEN '5TH'
      WHEN 'SIXTH' THEN '6TH' WHEN 'SEVENTH' THEN '7TH' WHEN 'EIGHTH' THEN '8TH' WHEN 'NINTH' THEN '9TH' WHEN 'TENTH' THEN '10TH'
      ELSE word END, ' ' ORDER BY place) AS line
    FROM regexp_split_to_table(app_private.plain_words(concat_ws(' ', line1, line2)), ' ') WITH ORDINALITY AS part(word, place)
    WHERE word <> '' AND word NOT IN ('APT', 'APARTMENT', 'UNIT', 'SUITE', 'STE', 'SPACE', 'SPC', 'SP', 'LOT', 'TRAILER', 'TRLR')
  ) street
  WHERE street.line IS NOT NULL;
$$;

ALTER TABLE public."SellerProperty"
  ADD COLUMN "yearBuilt" integer,
  ADD COLUMN stories integer,
  ADD COLUMN "parkingSpaces" integer,
  ADD COLUMN "hoaMonthly" numeric(10, 2),
  ADD COLUMN "testApprovedVersion" integer,
  ADD COLUMN "archivedAt" timestamp(3),
  ADD COLUMN "locatedAt" timestamp(3),
  ADD COLUMN "changedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ALTER COLUMN bathrooms TYPE numeric(3, 1);

-- Condition and features were free text. What the fixed lists cannot say moves into the description.
UPDATE public."SellerProperty" home
SET description = left(concat_ws(E'\n', nullif(btrim(home.description), ''), words.rest), 2000)
FROM (
  SELECT item.id, nullif(concat_ws(E'\n',
    CASE WHEN btrim(item.condition) <> '' AND lower(btrim(item.condition)) NOT IN ('move-in ready', 'mild fixer', 'fixer')
      THEN 'Condition: ' || btrim(item.condition) END,
    (SELECT 'Features: ' || string_agg(btrim(feature), ', ') FROM unnest(item.features) AS feature
      WHERE btrim(feature) <> '' AND lower(btrim(feature)) NOT IN ('adu', 'attached garage', 'garage', 'parking', 'pool', 'yard'))
  ), '') AS rest
  FROM public."SellerProperty" item
) words
WHERE words.id = home.id AND words.rest IS NOT NULL;

UPDATE public."SellerProperty" home SET features = ARRAY(
  SELECT DISTINCT found.code
  FROM unnest(home.features) AS feature
  JOIN (VALUES ('\mgarage', 'GARAGE'), ('\mparking\M', 'PARKING'), ('\mpool\M', 'POOL'), ('\m(back|front|side)?\s?yard\M', 'YARD'), ('\madu\M', 'ADU'),
    ('(single|one)[- ]story', 'SINGLE_STORY')) AS found(pattern, code) ON feature ~* found.pattern
  -- "No pool" and "Street parking only" say that there is none.
  WHERE feature !~* '^\s*(no|street|near)\M'
  ORDER BY 1);

ALTER TABLE public."SellerProperty"
  ALTER COLUMN features SET NOT NULL,
  ALTER COLUMN condition TYPE public."HomeCondition" USING (CASE
    WHEN condition ~* '\mnot\M' THEN NULL
    WHEN condition ~* 'move-?\s?in ready' THEN 'MOVE_IN_READY'
    WHEN condition ~* 'mild fixer' THEN 'MILD_FIXER'
    WHEN condition ~* '^\s*fixer' THEN 'FIXER' END)::public."HomeCondition";

-- A test approval lived only in the audit log and also wrote "ownership approved". It is its own fact now.
UPDATE public."SellerProperty" home SET
  "testApprovedVersion" = home."identityVersion",
  "ownershipVerificationStatus" = (CASE
    WHEN EXISTS (SELECT 1 FROM public."PropertyVerificationDecision" decision WHERE decision."propertyId" = home.id
      AND decision."propertyIdentityVersion" = home."identityVersion" AND decision.decision = 'APPROVED') THEN 'APPROVED'
    WHEN EXISTS (SELECT 1 FROM public."VerificationDocument" document WHERE document."propertyId" = home.id
      AND document."propertyIdentityVersion" = home."identityVersion" AND document."reviewStatus" = 'PENDING') THEN 'PENDING'
    ELSE 'NOT_SUBMITTED' END)::public."PropertyVerificationStatus"
FROM (
  SELECT DISTINCT ON (log."targetId") log."targetId", log.action, log.metadata ->> 'propertyIdentityVersion' AS version
  FROM public."AdminAuditLog" log
  WHERE log."targetType" = 'seller_property' AND log.action IN ('property_synthetic_test_approval', 'property_synthetic_test_revocation')
  ORDER BY log."targetId", log."createdAt" DESC, log.id DESC
) latest
WHERE latest."targetId" = home.id AND latest.action = 'property_synthetic_test_approval' AND latest.version = home."identityVersion"::text
  -- Papers sent or refused since then have ended it.
  AND home."ownershipVerificationStatus" = 'APPROVED';

UPDATE public."SellerProperty" SET
  -- Only suspending an account ever set the flag, and it archived every home of that account with it.
  "archivedAt" = CASE WHEN status = 'ARCHIVED' AND "flaggedForReviewAt" IS NULL THEN "updatedAt" END,
  "changedAt" = "updatedAt",
  -- A home without a price had 0.
  price = CASE WHEN price >= 10000 THEN price END,
  "addressFingerprint" = app_private.address_key("addressLine1", "addressLine2", city, state, zip);
-- Nobody reviews a home whose seller has not said that it is theirs to sell.
UPDATE public."SellerProperty" SET "ownershipVerificationStatus" = 'NOT_SUBMITTED'
WHERE "ownershipVerificationStatus" IN ('APPROVED', 'PENDING') AND ("authorityAttestedAt" IS NULL
  OR "authorityAttestedByUserId" IS DISTINCT FROM "ownerUserId" OR "authorityAttestedIdentityVersion" IS DISTINCT FROM "identityVersion");
-- One home has one verified seller, see the unique index below. The old key told "St" from "Street", so one address could be approved
-- twice. Whoever was checked with papers stays, then whoever has an accepted invite, then whoever was first. The others are asked for
-- papers. Two with papers stop this file: that is for a person to decide.
WITH approved AS (
  SELECT home.id, home."addressFingerprint", home."createdAt",
    EXISTS (SELECT 1 FROM public."VerificationDocument" document WHERE document."propertyId" = home.id
      AND document."propertyIdentityVersion" = home."identityVersion" AND document."reviewStatus" = 'APPROVED') AS checked,
    EXISTS (SELECT 1 FROM public."Invite" invite WHERE invite."propertyId" = home.id AND invite.status = 'ACCEPTED') AS dealing
  FROM public."SellerProperty" home WHERE home."ownershipVerificationStatus" = 'APPROVED' AND home."archivedAt" IS NULL
), ranked AS (
  SELECT id, checked, row_number() OVER (PARTITION BY "addressFingerprint" ORDER BY checked DESC, dealing DESC, "createdAt", id) AS place FROM approved
)
UPDATE public."SellerProperty" home SET "ownershipVerificationStatus" = 'NOT_SUBMITTED'
FROM ranked WHERE ranked.id = home.id AND ranked.place > 1 AND NOT ranked.checked;

ALTER TABLE public."SellerProperty"
  DROP COLUMN "garageArea",
  DROP COLUMN status,
  DROP COLUMN "flaggedForReviewAt",
  -- Whether it may back an invite: ownership approved and authority confirmed for the address as it is now. Stored, because
  -- Postgres cannot guess how many homes pass a rule that compares columns with each other, and then plans badly.
  ADD COLUMN ready boolean GENERATED ALWAYS AS (coalesce("archivedAt" IS NULL
    AND ("ownershipVerificationStatus" = 'APPROVED' OR "testApprovedVersion" = "identityVersion")
    AND "authorityAttestedAt" IS NOT NULL
    AND "authorityAttestedByUserId" = "ownerUserId"
    AND "authorityAttestedIdentityVersion" = "identityVersion", false)) STORED;
DROP TYPE public."PropertyStatus";
DROP INDEX public."SellerProperty_ownerUserId_idx";
DROP INDEX public."SellerProperty_city_state_idx";
DROP INDEX public."SellerProperty_propertyType_idx";
DROP INDEX public.seller_property_spatial_idx;
CREATE INDEX "SellerProperty_ownerUserId_archivedAt_idx" ON public."SellerProperty" ("ownerUserId", "archivedAt");
CREATE INDEX "SellerProperty_addressFingerprint_idx" ON public."SellerProperty" ("addressFingerprint");
-- One home has one verified seller.
CREATE UNIQUE INDEX "SellerProperty_verified_address_key" ON public."SellerProperty" ("addressFingerprint")
  WHERE "ownershipVerificationStatus" = 'APPROVED' AND "archivedAt" IS NULL;

-- The alternative text was the uploaded file's name. Sizes, order and captions are real now.
ALTER TABLE public."PropertyImage"
  DROP COLUMN "altText",
  ADD COLUMN widths integer[] NOT NULL DEFAULT ARRAY[]::integer[],
  ADD COLUMN width integer,
  ADD COLUMN height integer,
  ADD COLUMN placeholder text,
  ADD COLUMN caption text;
UPDATE public."PropertyImage" image SET "sortOrder" = numbered.place
FROM (SELECT id, row_number() OVER (PARTITION BY "propertyId", "propertyIdentityVersion" ORDER BY "sortOrder", "createdAt", id) - 1 AS place
  FROM public."PropertyImage") numbered
WHERE numbered.id = image.id;
DROP INDEX public."PropertyImage_propertyId_idx";
DROP INDEX public."PropertyImage_propertyId_propertyIdentityVersion_idx";
CREATE INDEX "PropertyImage_propertyId_propertyIdentityVersion_sortOrder_idx" ON public."PropertyImage" ("propertyId", "propertyIdentityVersion", "sortOrder");

-- Every decision is kept; the newest one for a version counts.
ALTER TABLE public."PropertyVerificationDecision" DROP CONSTRAINT "PropertyVerificationDecision_propertyId_propertyIdentityVersion";
CREATE INDEX "PropertyVerificationDecision_propertyId_propertyIdentityVer_idx" ON public."PropertyVerificationDecision" ("propertyId", "propertyIdentityVersion", "reviewedAt" DESC);
-- One repeated the reason for a no, the other said what an approval says anyway.
ALTER TABLE public."VerificationDocument" DROP COLUMN "reviewNotes", DROP COLUMN "reviewChecklist";
-- A longer one begins with the home as well and answers the same questions.
DROP INDEX public."VerificationDocument_propertyId_idx";
DROP INDEX public."VerificationDocument_propertyId_ownershipEvidenceKind_idx";

------------------------------------------------------------------------------------------------------
-- 6. Invites and conversations: facts and numbered lines.
------------------------------------------------------------------------------------------------------

ALTER TABLE public."Invite"
  ADD COLUMN "acceptedAt" timestamp(3),
  ADD COLUMN "endedAt" timestamp(3),
  ADD COLUMN "endReason" public."InviteEndReason",
  ADD COLUMN "endedByUserId" uuid,
  ADD COLUMN "stillInterestedAt" timestamp(3),
  ADD COLUMN "buyerNote" text,
  ADD CONSTRAINT "Invite_buyerNote_check" CHECK (char_length("buyerNote") BETWEEN 1 AND 500),
  ADD CONSTRAINT "Invite_endedByUserId_fkey" FOREIGN KEY ("endedByUserId") REFERENCES public."User"(id) ON DELETE SET NULL ON UPDATE RESTRICT;

UPDATE public."Invite" invite SET
  "acceptedAt" = CASE
    WHEN invite.status = 'ACCEPTED' THEN coalesce(invite."respondedAt", invite."updatedAt")
    WHEN invite.status = 'WITHDRAWN' THEN invite."respondedAt" END,
  "endedAt" = CASE
    WHEN invite.status = 'DECLINED' THEN coalesce(invite."respondedAt", invite."updatedAt")
    WHEN invite.status = 'EXPIRED' OR (invite.status IN ('SENT', 'VIEWED') AND invite."expiresAt" <= timezone('utc', now())) THEN invite."expiresAt"
    WHEN invite.status = 'WITHDRAWN' OR closed.reason IS NOT NULL THEN coalesce(closed.at, invite."updatedAt") END,
  "endReason" = (CASE
    -- A block closed every conversation of the two, also those that had ended before for their own reason.
    WHEN invite.status = 'DECLINED' THEN 'DECLINED'
    WHEN invite.status = 'EXPIRED' OR (invite.status IN ('SENT', 'VIEWED') AND invite."expiresAt" <= timezone('utc', now())) THEN 'EXPIRED'
    -- WITHDRAWN also stood for a buyer who paused and for people who were hidden or suspended. The log knows who did it.
    WHEN closed.withdrawal = 'withdraw_invite' THEN 'WITHDRAWN'
    WHEN closed.withdrawal = 'admin_withdraw_invite' THEN 'ADMIN'
    WHEN closed.reason = 'USER_BLOCKED' THEN 'BLOCKED'
    WHEN closed.reason = 'PROPERTY_IDENTITY_CHANGED' THEN 'HOME_CHANGED'
    WHEN invite.status = 'WITHDRAWN' OR closed.reason IS NOT NULL THEN 'UNAVAILABLE' END)::public."InviteEndReason"
FROM public."Invite" same
LEFT JOIN LATERAL (
  SELECT conversation."closedReason" AS reason, conversation."updatedAt" AS at, (
    SELECT log.action FROM public."AdminAuditLog" log
    WHERE log."targetId" = same.id AND log.action IN ('withdraw_invite', 'admin_withdraw_invite') ORDER BY log."createdAt" DESC LIMIT 1) AS withdrawal
  FROM public."Conversation" conversation WHERE conversation."inviteId" = same.id
) closed ON true
WHERE same.id = invite.id;
UPDATE public."Invite" invite SET "endedByUserId" = (
  SELECT block."blockerUserId" FROM public."UserBlock" block JOIN public."BuyerProfile" buyer ON buyer.id = invite."buyerProfileId"
  WHERE (block."blockerUserId", block."blockedUserId") IN ((invite."sellerId", buyer."userId"), (buyer."userId", invite."sellerId"))
  ORDER BY block."createdAt" LIMIT 1)
WHERE "endReason" = 'BLOCKED';

DROP INDEX public."Invite_sellerId_idx";
DROP INDEX public."Invite_sellerId_sentAt_idx";
DROP INDEX public."Invite_buyerProfileId_idx";
DROP INDEX public."Invite_propertyId_propertyIdentityVersion_idx";
ALTER TABLE public."Invite"
  DROP COLUMN title,
  DROP COLUMN status,
  DROP COLUMN "respondedAt",
  -- Which openings there are and what they say is in packages/validators. Every wording has its own number.
  DROP CONSTRAINT "Invite_opening_template_check",
  ADD CONSTRAINT "Invite_opening_check" CHECK (
    ("openingTemplateKey" IS NULL) = ("openingTemplateVersion" IS NULL) AND "openingTemplateVersion" >= 1
    AND ("openingNote" IS NULL OR ("openingTemplateKey" IS NOT NULL AND char_length("openingNote") BETWEEN 1 AND 500))),
  ADD CONSTRAINT "Invite_ended_check" CHECK (("endedAt" IS NULL) = ("endReason" IS NULL) AND ("endedAt" IS NOT NULL OR "endedByUserId" IS NULL)),
  -- A buyer who let it run out or said no can take that back once, for a month.
  ADD CONSTRAINT "Invite_still_interested_check" CHECK ("stillInterestedAt" IS NULL
    OR ("endedAt" IS NOT NULL AND "endReason" IN ('EXPIRED', 'DECLINED') AND "stillInterestedAt" <= "endedAt" + interval '30 days'));
DROP TYPE public."InviteStatus";
CREATE UNIQUE INDEX "Invite_open_key" ON public."Invite" ("sellerId", "buyerProfileId", "propertyId") WHERE "endedAt" IS NULL;
CREATE INDEX "Invite_sellerId_sentAt_idx" ON public."Invite" ("sellerId", "sentAt" DESC);
CREATE INDEX "Invite_buyerProfileId_sentAt_idx" ON public."Invite" ("buyerProfileId", "sentAt" DESC);
CREATE INDEX "Invite_endedByUserId_idx" ON public."Invite" ("endedByUserId");
-- Finds the unanswered invites whose time is up.
CREATE INDEX "Invite_waiting_expiresAt_idx" ON public."Invite" ("expiresAt") WHERE "endedAt" IS NULL AND "acceptedAt" IS NULL;

ALTER TABLE public."Conversation" ADD COLUMN "lastSeq" integer NOT NULL DEFAULT 0;
ALTER TABLE public."Message"
  ADD COLUMN seq integer NOT NULL DEFAULT 0,
  ADD COLUMN event public."MessageEvent",
  ADD COLUMN "actorUserId" uuid,
  ADD COLUMN "refId" text;
ALTER TABLE public."ConversationParticipant"
  ADD COLUMN "lastReadSeq" integer NOT NULL DEFAULT 0,
  ADD COLUMN "newsSeq" integer NOT NULL DEFAULT 0,
  ADD COLUMN "archivedSeq" integer;

UPDATE public."Message" message SET seq = numbered.seq,
  event = (CASE
    WHEN message.kind <> 'SYSTEM' THEN NULL
    WHEN message.body LIKE '%tour%proposed%' THEN 'TOUR_PROPOSED'
    WHEN message.body LIKE '%tour%confirmed%' THEN 'TOUR_CONFIRMED'
    WHEN message.body LIKE '%tour%cancelled%' THEN 'TOUR_CANCELLED'
    ELSE 'DEAL_ENDED' END)::public."MessageEvent"
FROM (SELECT id, row_number() OVER (PARTITION BY "conversationId" ORDER BY "createdAt", id) AS seq FROM public."Message") numbered
WHERE numbered.id = message.id;
UPDATE public."Conversation" conversation SET "lastSeq" = counted.last
FROM (SELECT "conversationId", max(seq) AS last FROM public."Message" GROUP BY "conversationId") counted
WHERE counted."conversationId" = conversation.id;
UPDATE public."ConversationParticipant" participant SET "lastReadSeq" = message.seq
FROM public."Message" message WHERE message.id = participant."lastReadMessageId";
-- What somebody wrote themselves they have read, and only what the other one wrote is news.
UPDATE public."ConversationParticipant" participant SET "newsSeq" = coalesce(line.theirs, 0), "lastReadSeq" = greatest(participant."lastReadSeq", line.mine)
FROM (
  SELECT me."conversationId", me."userId", max(message.seq) FILTER (WHERE message."senderUserId" = me."userId") AS mine,
    max(message.seq) FILTER (WHERE message."senderUserId" <> me."userId") AS theirs
  FROM public."ConversationParticipant" me JOIN public."Message" message ON message."conversationId" = me."conversationId" GROUP BY 1, 2
) line WHERE (line."conversationId", line."userId") = (participant."conversationId", participant."userId");

DROP INDEX public."Message_conversationId_createdAt_id_idx";
CREATE UNIQUE INDEX "Message_conversationId_seq_key" ON public."Message" ("conversationId", seq);
ALTER TABLE public."Message"
  DROP CONSTRAINT "Message_kind_shape_check",
  ADD CONSTRAINT "Message_kind_shape_check" CHECK (CASE kind
    WHEN 'SYSTEM' THEN "senderUserId" IS NULL AND "templateKey" IS NULL AND "templateVersion" IS NULL AND event IS NOT NULL
    WHEN 'GUIDED' THEN "senderUserId" IS NOT NULL AND "templateKey" IS NOT NULL AND "templateVersion" IS NOT NULL
    WHEN 'FREE_TEXT' THEN "senderUserId" IS NOT NULL AND "templateKey" IS NULL AND "templateVersion" IS NULL
    WHEN 'INVITE' THEN "senderUserId" IS NOT NULL AND ("templateKey" IS NULL) = ("templateVersion" IS NULL) END),
  ADD CONSTRAINT "Message_event_check" CHECK (kind = 'SYSTEM' OR (event IS NULL AND "actorUserId" IS NULL AND "refId" IS NULL)),
  ADD CONSTRAINT "Message_seq_check" CHECK (seq > 0);

ALTER TABLE public."ConversationParticipant" DROP COLUMN "lastReadMessageId";
ALTER TABLE public."Conversation" DROP COLUMN status, DROP COLUMN "closedReason";
DROP TYPE public."ConversationStatus";
DROP TYPE public."ConversationClosedReason";

------------------------------------------------------------------------------------------------------
-- 7. Tours: one row per proposal.
------------------------------------------------------------------------------------------------------

CREATE TABLE public."Tour" (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  "conversationId" uuid NOT NULL,
  "proposedByUserId" uuid NOT NULL,
  status public."TourStatus" NOT NULL DEFAULT 'PROPOSED',
  slots timestamptz(3)[] NOT NULL,
  "startsAt" timestamptz(3),
  "durationMinutes" integer NOT NULL,
  "clientActionId" uuid NOT NULL,
  "decidedAt" timestamptz(3),
  "decidedByUserId" uuid,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamptz(3) NOT NULL,
  CONSTRAINT "Tour_pkey" PRIMARY KEY (id),
  CONSTRAINT "Tour_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."Conversation"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "Tour_proposer_fkey" FOREIGN KEY ("conversationId", "proposedByUserId") REFERENCES public."ConversationParticipant"("conversationId", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "Tour_shape_check" CHECK (cardinality(slots) BETWEEN 1 AND 3 AND "durationMinutes" IN (30, 60, 90, 120)),
  CONSTRAINT "Tour_decision_check" CHECK ((status = 'PROPOSED') = ("decidedAt" IS NULL) AND (status NOT IN ('CONFIRMED', 'DONE') OR "startsAt" IS NOT NULL))
);
INSERT INTO public."Tour" (id, "conversationId", "proposedByUserId", status, slots, "startsAt", "durationMinutes",
  "clientActionId", "decidedAt", "decidedByUserId", "createdAt", "updatedAt")
SELECT tour.id, tour."conversationId", tour."proposedByUserId", moved.status::public."TourStatus",
  ARRAY[timezone('utc', tour."startsAt")], CASE WHEN tour.status = 'CONFIRMED' THEN timezone('utc', tour."startsAt") END,
  tour."durationMinutes", tour."lastActionId",
  CASE WHEN moved.status <> 'PROPOSED' THEN timezone('utc', tour."updatedAt") END,
  -- Nobody decided about a tour that ended with its deal.
  CASE WHEN tour.status = 'CANCELLED' OR moved.status IN ('CONFIRMED', 'DONE') THEN tour."lastActorUserId" END,
  timezone('utc', tour."createdAt"), timezone('utc', tour."updatedAt")
FROM public."TourSchedule" tour
JOIN public."Conversation" conversation ON conversation.id = tour."conversationId"
JOIN public."Invite" invite ON invite.id = conversation."inviteId"
CROSS JOIN LATERAL (SELECT CASE
  WHEN tour.status = 'CONFIRMED' AND tour."startsAt" <= timezone('utc', now()) THEN 'DONE'
  WHEN tour.status <> 'CANCELLED' AND invite."endedAt" IS NULL THEN tour.status
  ELSE 'CANCELLED' END AS status) moved;
-- There was one row for each conversation, so the lines about an earlier proposal have nothing to point to.
UPDATE public."Message" message SET "refId" = tour.id::text
FROM public."Tour" tour WHERE tour."conversationId" = message."conversationId" AND message.event::text LIKE 'TOUR_%' AND message.seq >= (
  SELECT max(line.seq) FROM public."Message" line WHERE line."conversationId" = message."conversationId" AND line.event = 'TOUR_PROPOSED');
CREATE UNIQUE INDEX "Tour_conversationId_clientActionId_key" ON public."Tour" ("conversationId", "clientActionId");
CREATE UNIQUE INDEX "Tour_proposed_key" ON public."Tour" ("conversationId") WHERE status = 'PROPOSED';
CREATE UNIQUE INDEX "Tour_confirmed_key" ON public."Tour" ("conversationId") WHERE status = 'CONFIRMED';
CREATE INDEX "Tour_conversationId_proposedByUserId_idx" ON public."Tour" ("conversationId", "proposedByUserId");
CREATE INDEX "Tour_conversationId_createdAt_idx" ON public."Tour" ("conversationId", "createdAt");

------------------------------------------------------------------------------------------------------
-- 8. Letters of intent: a closed one can be followed by a new one.
------------------------------------------------------------------------------------------------------

ALTER TABLE public."LoiNegotiation"
  ADD COLUMN attempt integer NOT NULL DEFAULT 1,
  ADD COLUMN "sellerContact" jsonb,
  ADD CONSTRAINT "LoiNegotiation_attempt_check" CHECK (attempt > 0);
DROP INDEX public."LoiNegotiation_conversationId_key";
DROP INDEX public."LoiNegotiation_inviteId_key";
CREATE UNIQUE INDEX "LoiNegotiation_conversationId_attempt_key" ON public."LoiNegotiation" ("conversationId", attempt);
CREATE UNIQUE INDEX "LoiNegotiation_open_key" ON public."LoiNegotiation" ("conversationId") WHERE "closedAt" IS NULL;
CREATE INDEX "LoiNegotiation_inviteId_idx" ON public."LoiNegotiation" ("inviteId");

-- What somebody adds to a letter's costs for themselves. It never becomes part of a letter, so the other side cannot get it with one.
CREATE TABLE public."LoiOwnCosts" (
  "userId" uuid NOT NULL,
  "propertyId" text NOT NULL,
  costs jsonb NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  CONSTRAINT "LoiOwnCosts_pkey" PRIMARY KEY ("userId", "propertyId"),
  CONSTRAINT "LoiOwnCosts_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "LoiOwnCosts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES public."SellerProperty"(id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "LoiOwnCosts_propertyId_idx" ON public."LoiOwnCosts" ("propertyId");
-- Until now each side's notes stood in the letters themselves. The newest ones for a home stay theirs: a share as a share, a sum as a sum.
INSERT INTO public."LoiOwnCosts" ("userId", "propertyId", costs, "updatedAt")
SELECT DISTINCT ON (person.id, letter."propertyId") person.id, letter."propertyId", jsonb_build_object('agent', note.agent, 'other', note.other), letter."updatedAt"
FROM public."LoiNegotiation" letter
CROSS JOIN LATERAL (VALUES (letter."buyerUserId", NULL, 'buyerOtherClosingCostsCents'), (letter."sellerUserId", 'sellerAgentCommissionAmount', 'sellerOtherClosingCostsCents')) AS person (id, agent, other)
LEFT JOIN public."LoiRevision" version ON version.id = letter."currentRevisionId"
LEFT JOIN public."LoiDraft" draft ON draft."negotiationId" = letter.id AND draft."ownerUserId" = person.id
CROSS JOIN LATERAL (SELECT coalesce(draft.terms, version.terms) #> '{costsAndCredits,closingCostEstimates}' AS costs) typed
CROSS JOIN LATERAL (SELECT
  nullif(jsonb_strip_nulls(jsonb_build_object(
    'bps', (substring(typed.costs ->> person.agent FROM '^\s*(\d\d?(?:\.\d\d?)?|100(?:\.00?)?)\s*%\s*$')::numeric * 100)::integer,
    'cents', (replace(substring(typed.costs ->> person.agent FROM '^\s*\$?\s*((?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d\d?)?)\s*$'), ',', '')::numeric * 100)::bigint)), '{}') AS agent,
  nullif(typed.costs -> person.other, 'null') AS other) note
WHERE note.agent IS NOT NULL OR note.other IS NOT NULL
ORDER BY person.id, letter."propertyId", letter."updatedAt" DESC;

-- One counter for every save of a draft: no number ever stands for two texts, also after one was discarded.
CREATE SEQUENCE public."LoiDraft_draftVersion_seq" AS integer OWNED BY public."LoiDraft"."draftVersion";
SELECT setval('public."LoiDraft_draftVersion_seq"', max("draftVersion")) FROM public."LoiDraft";
ALTER TABLE public."LoiDraft" ALTER COLUMN "draftVersion" SET DEFAULT nextval('public."LoiDraft_draftVersion_seq"');

------------------------------------------------------------------------------------------------------
-- 9. Notifications, e-mail, saved work and background jobs.
------------------------------------------------------------------------------------------------------

-- A notification links to one page. Opening that page marks it read.
ALTER TABLE public."Notification"
  ADD COLUMN "eventKey" text,
  ADD COLUMN about text,
  ADD COLUMN href text NOT NULL DEFAULT '/';
UPDATE public."Notification" SET href = CASE
  WHEN type IN ('LOI_UPDATE', 'LOI_EXPIRED') AND metadata ->> 'negotiationId' ~ '^[0-9a-f-]{36}$' THEN '/negotiations/' || (metadata ->> 'negotiationId')
  WHEN type LIKE 'LOI%' THEN '/messages'
  WHEN type = 'invite_received' OR (type IN ('invite_expired', 'invite_withdrawn') AND NOT coalesce(metadata ? 'buyerProfileId', false)) THEN '/buyer/invites'
  WHEN type LIKE 'invite%' THEN '/seller/invites'
  WHEN type LIKE 'badge%' OR (type = 'document_reviewed' AND metadata ->> 'documentType' IS DISTINCT FROM 'OWNERSHIP') THEN '/buyer/badges'
  WHEN type = 'document_reviewed' OR type LIKE 'seller_access%' THEN '/seller/properties'
  WHEN type LIKE 'buyer_profile%' THEN '/buyer/profile'
  WHEN type LIKE 'admin%' THEN '/admin'
  WHEN type LIKE 'account%' THEN '/account'
  ELSE '/' END;
ALTER TABLE public."Notification"
  DROP COLUMN metadata,
  ADD CONSTRAINT "Notification_href_check" CHECK (href ~ '^/([^/\\]|$)');
CREATE UNIQUE INDEX "Notification_userId_eventKey_key" ON public."Notification" ("userId", "eventKey");
DROP INDEX public."Notification_userId_readAt_idx";
CREATE INDEX "Notification_unread_idx" ON public."Notification" ("userId") WHERE "readAt" IS NULL;

-- Nothing the old queue still held is worth sending after this change.
UPDATE public."EmailOutbox" SET status = 'CANCELLED', "lockedAt" = NULL, "leaseUntil" = NULL, "workerId" = NULL, "nextAttemptAt" = NULL,
  "lastError" = 'Left over from the old mail queue.'
WHERE status IN ('PENDING', 'SENDING', 'FAILED');
ALTER TABLE public."EmailOutbox" RENAME COLUMN type TO kind;
ALTER TABLE public."EmailOutbox"
  ADD COLUMN "userId" uuid,
  ADD COLUMN "subjectId" text,
  ADD COLUMN data jsonb NOT NULL DEFAULT '{}';
UPDATE public."EmailOutbox" SET
  "userId" = coalesce("messageRecipientUserId", "loiRecipientUserId", "tourRecipientUserId"),
  "subjectId" = coalesce("inviteId", "messageConversationId"::text, "loiNegotiationId"::text, "tourScheduleId"::text);
ALTER TABLE public."EmailOutbox"
  DROP CONSTRAINT "EmailOutbox_delivery_reference_check",
  DROP CONSTRAINT "EmailOutbox_loi_binding_check",
  DROP CONSTRAINT "EmailOutbox_messaging_payload_content_free_check",
  DROP CONSTRAINT "EmailOutbox_tour_binding_check",
  DROP CONSTRAINT "EmailOutbox_unread_message_references_check",
  DROP COLUMN "to",
  DROP COLUMN subject,
  DROP COLUMN "templateName",
  DROP COLUMN payload,
  DROP COLUMN "inviteId",
  DROP COLUMN "messageConversationId",
  DROP COLUMN "messageRecipientUserId",
  DROP COLUMN "loiNegotiationId",
  DROP COLUMN "loiRevisionId",
  DROP COLUMN "loiRecipientUserId",
  DROP COLUMN "tourScheduleId",
  DROP COLUMN "tourRevision",
  DROP COLUMN "tourRecipientUserId",
  DROP COLUMN "tourEvent",
  ADD CONSTRAINT "EmailOutbox_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT;
DROP INDEX public."EmailOutbox_status_nextAttemptAt_idx";
-- It only covered mail with fewer than five attempts. A failed mail is now tried again for two days.
DROP INDEX public."EmailOutbox_claimable_createdAt_idx";
CREATE INDEX "EmailOutbox_userId_kind_subjectId_idx" ON public."EmailOutbox" ("userId", kind, "subjectId");
DROP TABLE public."TourSchedule";
-- They are kept for two days so that a repeated request finds them. Deleting a photo needs its place, which an old one would hold.
DELETE FROM public."UploadSession" WHERE status IN ('FINALIZED', 'CLEANED');
-- An upload outlives its home, so that the file is still removed when the home is deleted.
ALTER TABLE public."UploadSession"
  DROP CONSTRAINT "UploadSession_propertyId_fkey",
  DROP CONSTRAINT "UploadSession_scope_check",
  ADD CONSTRAINT "UploadSession_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES public."SellerProperty"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  ADD CONSTRAINT "UploadSession_scope_check" CHECK (
    (purpose = 'BUYER_VERIFICATION' AND "buyerProfileId" IS NOT NULL AND "propertyId" IS NULL)
    OR (purpose IN ('PROPERTY_IMAGE', 'PROPERTY_OWNERSHIP') AND "buyerProfileId" IS NULL));

CREATE TABLE public."SellerBuyerMark" (
  "sellerId" uuid NOT NULL,
  "buyerProfileId" text NOT NULL,
  "savedAt" timestamptz(3),
  "hiddenAt" timestamptz(3),
  "lastViewedAt" timestamptz(3),
  "seenBudgetMax" integer,
  "seenAreas" uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  note text,
  "updatedAt" timestamptz(3) NOT NULL,
  CONSTRAINT "SellerBuyerMark_pkey" PRIMARY KEY ("sellerId", "buyerProfileId"),
  CONSTRAINT "SellerBuyerMark_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "SellerBuyerMark_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES public."BuyerProfile"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "SellerBuyerMark_note_check" CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500)
);
CREATE INDEX "SellerBuyerMark_sellerId_savedAt_idx" ON public."SellerBuyerMark" ("sellerId", "savedAt" DESC);
CREATE INDEX "SellerBuyerMark_buyerProfileId_lastViewedAt_idx" ON public."SellerBuyerMark" ("buyerProfileId", "lastViewedAt");

CREATE TABLE public."SavedSearch" (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  "userId" uuid NOT NULL,
  name text NOT NULL,
  query text NOT NULL,
  "propertyId" text,
  alert public."AlertFrequency" NOT NULL DEFAULT 'DAILY',
  "checkedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "viewedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamptz(3) NOT NULL,
  CONSTRAINT "SavedSearch_pkey" PRIMARY KEY (id),
  CONSTRAINT "SavedSearch_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "SavedSearch_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES public."SellerProperty"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "SavedSearch_text_check" CHECK (char_length(name) BETWEEN 1 AND 80 AND char_length(query) <= 2000)
);
CREATE UNIQUE INDEX "SavedSearch_userId_query_key" ON public."SavedSearch" ("userId", query);
CREATE INDEX "SavedSearch_propertyId_idx" ON public."SavedSearch" ("propertyId");

-- The buyers a saved search has already reported, so that nobody is reported twice.
CREATE TABLE public."SavedSearchHit" (
  "savedSearchId" uuid NOT NULL,
  "buyerProfileId" text NOT NULL,
  "foundAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SavedSearchHit_pkey" PRIMARY KEY ("savedSearchId", "buyerProfileId"),
  CONSTRAINT "SavedSearchHit_savedSearchId_fkey" FOREIGN KEY ("savedSearchId") REFERENCES public."SavedSearch"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "SavedSearchHit_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES public."BuyerProfile"(id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "SavedSearchHit_buyerProfileId_idx" ON public."SavedSearchHit" ("buyerProfileId");

-- The different buyers a seller was shown on one day in Los Angeles. The daily limit counts these, not page loads.
CREATE TABLE public."BuyersShown" (
  "sellerId" uuid NOT NULL,
  day date NOT NULL,
  ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  CONSTRAINT "BuyersShown_pkey" PRIMARY KEY ("sellerId", day),
  CONSTRAINT "BuyersShown_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE TABLE public."JobRun" (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  job text NOT NULL,
  "startedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" timestamptz(3),
  ok boolean,
  result jsonb,
  error text,
  CONSTRAINT "JobRun_pkey" PRIMARY KEY (id)
);
CREATE INDEX "JobRun_job_startedAt_idx" ON public."JobRun" (job, "startedAt" DESC);
DROP TABLE public."WorkerHeartbeat";
DROP TABLE public."RateLimitBucket";

-- Counting a request no longer removes old counters as well: a job does that, and requests stop waiting for each other.
CREATE OR REPLACE FUNCTION app_private.consume_rate_limit(
  p_namespace text,
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS TABLE (allowed boolean, limit_value integer, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  current_count integer;
  current_expires_at timestamptz;
  request_time timestamptz := clock_timestamp();
BEGIN
  IF p_namespace IS NULL OR btrim(p_namespace) = '' OR length(p_namespace) > 128
    OR p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$'
    OR p_limit IS NULL OR p_limit < 1
    OR p_window_seconds IS NULL OR p_window_seconds < 1
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'LIBER_RATE_LIMIT_ARGUMENT_INVALID';
  END IF;

  INSERT INTO app_private.rate_limit_buckets AS bucket (namespace, key_hash, hit_count, window_seconds, window_started_at, expires_at, updated_at)
  VALUES (p_namespace, p_key_hash, 1, p_window_seconds, request_time, request_time + make_interval(secs => p_window_seconds), request_time)
  ON CONFLICT (namespace, key_hash) DO UPDATE SET (hit_count, window_seconds, window_started_at, expires_at, updated_at) = (
    -- A window that is over, or of another length than now, begins anew.
    SELECT CASE WHEN over THEN 1 ELSE bucket.hit_count + 1 END, excluded.window_seconds,
      CASE WHEN over THEN request_time ELSE bucket.window_started_at END,
      CASE WHEN over THEN excluded.expires_at ELSE bucket.expires_at END, request_time
    FROM (SELECT bucket.window_seconds <> excluded.window_seconds OR bucket.expires_at <= request_time AS over) window_state
  )
  RETURNING hit_count, expires_at INTO current_count, current_expires_at;

  RETURN QUERY SELECT current_count <= p_limit, p_limit,
    CASE WHEN current_count <= p_limit THEN 0 ELSE greatest(1, ceil(extract(epoch FROM (current_expires_at - request_time)))::integer) END;
END;
$$;

------------------------------------------------------------------------------------------------------
-- 10. The rules, each written once.
------------------------------------------------------------------------------------------------------

-- Who may deal as a seller now.
CREATE VIEW app_private.active_sellers AS
SELECT account.id AS user_id
FROM public."User" account
JOIN public."SellerAccess" access ON access."userId" = account.id
WHERE account.status = 'ACTIVE' AND 'SELLER' = ANY (account.roles) AND access.status = 'APPROVED';

-- Whose conversations as a buyer may go on now. Pausing a profile hides it from search and nothing else.
CREATE VIEW app_private.active_buyers AS
SELECT profile.id AS profile_id, profile."userId" AS user_id
FROM public."BuyerProfile" profile
JOIN public."User" account ON account.id = profile."userId"
WHERE account.status = 'ACTIVE' AND 'BUYER' = ANY (account.roles) AND profile."hiddenAt" IS NULL;

-- Which buyers sellers can find and invite: published, and looking in at least one place that is open.
CREATE VIEW app_private.listed_buyers AS
SELECT buyer.profile_id, buyer.user_id
FROM app_private.active_buyers buyer
JOIN public."BuyerProfile" profile ON profile.id = buyer.profile_id
WHERE profile.status = 'ACTIVE' AND EXISTS (
  SELECT 1 FROM public.buyer_desired_service_areas wanted
  JOIN public.service_areas area ON area.id = wanted.service_area_id AND area.active
  JOIN public.markets market ON market.id = area.market_id AND market.active
  WHERE wanted.buyer_profile_id = profile.id);

-- Which homes may back an invite. The rule is the column.
CREATE VIEW app_private.ready_homes AS
SELECT home.id AS property_id, home."ownerUserId" AS owner_id, home."identityVersion" AS version FROM public."SellerProperty" home WHERE home.ready;

-- The one answer to "may these two deal?".
--   phase  WAITING (sent, not answered), OPEN (accepted) or ENDED (for good, see end_reason)
--   hold   who or what is not ready now: SELLER, BUYER or HOME. Nothing can be sent until it is ready again.
CREATE VIEW app_private.deals AS
SELECT invite.id AS invite_id, conversation.id AS conversation_id,
  invite."sellerId" AS seller_id, buyer."userId" AS buyer_id,
  invite."buyerProfileId" AS buyer_profile_id, invite."propertyId" AS property_id,
  state.phase,
  CASE WHEN state.phase = 'ENDED' THEN coalesce(invite."endReason"::text, 'EXPIRED') END AS end_reason,
  CASE WHEN state.phase = 'ENDED' THEN NULL
    WHEN active_seller.user_id IS NULL THEN 'SELLER'
    WHEN active_buyer.profile_id IS NULL THEN 'BUYER'
    WHEN ready_home.property_id IS NULL THEN 'HOME' END AS hold
FROM public."Invite" invite
JOIN public."Conversation" conversation ON conversation."inviteId" = invite.id
JOIN public."BuyerProfile" buyer ON buyer.id = invite."buyerProfileId"
CROSS JOIN LATERAL (SELECT CASE
  WHEN invite."endedAt" IS NOT NULL THEN 'ENDED'
  WHEN invite."acceptedAt" IS NOT NULL THEN 'OPEN'
  WHEN invite."expiresAt" <= timezone('utc', now()) THEN 'ENDED'
  ELSE 'WAITING' END AS phase) state
LEFT JOIN app_private.active_sellers active_seller ON active_seller.user_id = invite."sellerId"
LEFT JOIN app_private.active_buyers active_buyer ON active_buyer.profile_id = invite."buyerProfileId"
LEFT JOIN app_private.ready_homes ready_home ON ready_home.property_id = invite."propertyId"
  AND ready_home.owner_id = invite."sellerId" AND ready_home.version = invite."propertyIdentityVersion";

-- Why this seller may not send this invite, or null. BUYER_GONE also covers a block: never say which.
CREATE FUNCTION app_private.invite_refusal(p_seller uuid, p_profile text, p_property text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM app_private.active_sellers WHERE user_id = p_seller) THEN 'SELLER_NOT_READY'
    WHEN NOT EXISTS (SELECT 1 FROM app_private.ready_homes WHERE property_id = p_property AND owner_id = p_seller) THEN 'HOME_NOT_READY'
    WHEN NOT EXISTS (
      SELECT 1 FROM app_private.listed_buyers buyer
      WHERE buyer.profile_id = p_profile AND buyer.user_id <> p_seller AND NOT EXISTS (
        SELECT 1 FROM public."UserBlock" block
        WHERE (block."blockerUserId" = p_seller AND block."blockedUserId" = buyer.user_id)
          OR (block."blockerUserId" = buyer.user_id AND block."blockedUserId" = p_seller))
    ) THEN 'BUYER_GONE'
    WHEN EXISTS (
      SELECT 1 FROM app_private.deals deal
      WHERE deal.seller_id = p_seller AND deal.buyer_profile_id = p_profile AND deal.property_id = p_property AND deal.phase <> 'ENDED'
    ) THEN 'DUPLICATE'
  END;
$$;

-- Closes the letter that is still open in a conversation.
CREATE FUNCTION app_private.close_letters(p_conversation uuid, p_reason public."LoiClosedReason")
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  letter record;
  moment timestamp(3) := timezone('utc', clock_timestamp());
BEGIN
  FOR letter IN
    SELECT id, "currentRevisionId" FROM public."LoiNegotiation"
    WHERE "conversationId" = p_conversation AND "closedAt" IS NULL ORDER BY id FOR NO KEY UPDATE
  LOOP
    UPDATE public."LoiNegotiation"
    SET status = 'READ_ONLY', "closedReason" = p_reason, "closedAt" = moment, "updatedAt" = moment
    WHERE id = letter.id;
    INSERT INTO public."LoiEvent" ("negotiationId", "revisionId", type, "clientActionId", metadata, "createdAt")
    VALUES (letter.id, letter."currentRevisionId", 'FROZEN', gen_random_uuid(), jsonb_build_object('reason', p_reason), moment);
  END LOOP;
END;
$$;

-- Ends deals for good: the invite, its open tour times and its open letter, with one line in the conversation.
-- Returns the ones it ended, so the caller can tell the people concerned, with the agreed tour that will not take place now.
CREATE FUNCTION app_private.end_invites(p_invites text[], p_reason public."InviteEndReason", p_actor uuid DEFAULT NULL)
RETURNS TABLE (invite_id text, conversation_id uuid, tour_id uuid, tour_starts_at timestamptz)
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  deal record;
  moment timestamp(3) := timezone('utc', clock_timestamp());
  reason public."InviteEndReason";
  actor uuid;
BEGIN
  FOR deal IN
    SELECT invite.id, invite."acceptedAt", invite."expiresAt", conversation.id AS conversation
    FROM public."Invite" invite
    JOIN public."Conversation" conversation ON conversation."inviteId" = invite.id
    WHERE invite.id = ANY (p_invites) AND invite."endedAt" IS NULL
    ORDER BY invite.id
    FOR NO KEY UPDATE OF invite, conversation
  LOOP
    -- What nobody answered in time has expired, whatever comes afterwards. After a block "declined" would give it away.
    reason := CASE WHEN deal."acceptedAt" IS NULL AND deal."expiresAt" <= moment THEN 'EXPIRED' ELSE p_reason END;
    actor := CASE WHEN reason <> 'EXPIRED' THEN p_actor END;
    UPDATE public."Invite" SET
      "endedAt" = CASE WHEN reason = 'EXPIRED' THEN least(deal."expiresAt", moment) ELSE moment END,
      "endReason" = reason, "endedByUserId" = actor, "updatedAt" = moment
    WHERE id = deal.id;
    SELECT tour.id, tour."startsAt" INTO tour_id, tour_starts_at FROM public."Tour" tour
    WHERE tour."conversationId" = deal.conversation AND tour.status = 'CONFIRMED' AND tour."startsAt" > clock_timestamp();
    UPDATE public."Tour" SET
      status = (CASE WHEN status = 'CONFIRMED' AND "startsAt" <= clock_timestamp() THEN 'DONE' ELSE 'CANCELLED' END)::public."TourStatus",
      "decidedAt" = coalesce("decidedAt", clock_timestamp()), "decidedByUserId" = coalesce("decidedByUserId", actor), "updatedAt" = clock_timestamp()
    WHERE "conversationId" = deal.conversation AND status IN ('PROPOSED', 'CONFIRMED');
    PERFORM app_private.close_letters(deal.conversation, (CASE reason
      WHEN 'BLOCKED' THEN 'PARTICIPANTS_BLOCKED'
      WHEN 'HOME_CHANGED' THEN 'PROPERTY_IDENTITY_CHANGED'
      WHEN 'HOME_ARCHIVED' THEN 'PROPERTY_NO_LONGER_ELIGIBLE'
      WHEN 'ADMIN' THEN 'ADMIN_RESTRICTED'
      ELSE 'INVITE_NO_LONGER_ELIGIBLE' END)::public."LoiClosedReason");
    INSERT INTO public."Message" ("conversationId", kind, event, "actorUserId", body, "clientMessageId", "createdAt")
    VALUES (deal.conversation, 'SYSTEM', 'DEAL_ENDED', actor, 'This conversation has ended.', gen_random_uuid(), moment);
    invite_id := deal.id;
    conversation_id := deal.conversation;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- Two people blocking and inviting each other at the same moment wait for one another here.
CREATE FUNCTION app_private.lock_pair(p_one uuid, p_other uuid)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('pair:' || least(p_one, p_other)::text || ':' || greatest(p_one, p_other)::text, 0));
$$;

------------------------------------------------------------------------------------------------------
-- 11. What the database does by itself.
------------------------------------------------------------------------------------------------------

-- A published profile always looks in at least one place that is open.
CREATE FUNCTION app_private.require_open_area()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  profile_id text;
  wanted uuid[];
  open_markets uuid[];
BEGIN
  IF TG_TABLE_NAME = 'BuyerProfile' THEN
    profile_id := NEW.id;
  ELSE
    profile_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.buyer_profile_id ELSE NEW.buyer_profile_id END;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."BuyerProfile" WHERE id = profile_id AND status = 'ACTIVE') THEN
    RETURN NULL;
  END IF;
  wanted := ARRAY(SELECT service_area_id FROM public.buyer_desired_service_areas WHERE buyer_profile_id = profile_id);
  -- Whoever closes one of them right now finishes first, and what is read then is the new state. Always markets before areas.
  open_markets := ARRAY(SELECT held.id FROM (
    SELECT id, active FROM public.markets WHERE id IN (SELECT market_id FROM public.service_areas WHERE id = ANY (wanted)) ORDER BY id FOR SHARE
  ) held WHERE held.active);
  IF NOT EXISTS (SELECT 1 FROM (
    SELECT active, market_id FROM public.service_areas WHERE id = ANY (wanted) ORDER BY id FOR SHARE
  ) held WHERE held.active AND held.market_id = ANY (open_markets)) THEN
    RAISE EXCEPTION 'Active buyer profile % needs an open area.', profile_id USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER buyer_profile_active_service_area_check AFTER INSERT OR UPDATE OF status ON public."BuyerProfile"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.require_open_area();
CREATE CONSTRAINT TRIGGER buyer_desired_service_area_active_profile_check AFTER INSERT OR DELETE OR UPDATE ON public.buyer_desired_service_areas
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.require_open_area();
DROP FUNCTION app_private.enforce_active_buyer_primary_service_area();

-- Closing an area or a market takes the buyers out of search who looked nowhere else.
CREATE OR REPLACE FUNCTION app_private.draft_buyers_for_deactivated_geography()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  affected text[];
BEGIN
  IF NOT (OLD.active AND NOT NEW.active) THEN
    RETURN NULL;
  END IF;
  SELECT array_agg(locked.id) INTO affected
  FROM (
    SELECT profile.id
    FROM public."BuyerProfile" profile
    WHERE profile.status = 'ACTIVE' AND EXISTS (
      SELECT 1 FROM public.buyer_desired_service_areas wanted JOIN public.service_areas area ON area.id = wanted.service_area_id
      WHERE wanted.buyer_profile_id = profile.id AND CASE WHEN TG_TABLE_NAME = 'markets' THEN area.market_id ELSE area.id END = OLD.id
    ) AND NOT EXISTS (
      SELECT 1 FROM public.buyer_desired_service_areas wanted
      JOIN public.service_areas area ON area.id = wanted.service_area_id AND area.active
      JOIN public.markets market ON market.id = area.market_id AND market.active
      WHERE wanted.buyer_profile_id = profile.id
    )
    ORDER BY profile.id
    FOR NO KEY UPDATE OF profile NOWAIT
  ) locked;
  UPDATE public."BuyerProfile" SET status = 'DRAFT', "updatedAt" = timezone('utc', now()) WHERE id = ANY (affected);
  RETURN NULL;
EXCEPTION
  WHEN lock_not_available THEN
    RAISE EXCEPTION 'Closing this area conflicts with a buyer who is saving right now; try again.' USING ERRCODE = '55P03';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.revoke_badges_for_invalid_evidence()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF OLD."reviewStatus" = 'APPROVED' AND NEW."reviewStatus" <> 'APPROVED' THEN
    UPDATE public."BuyerBadge" SET status = 'REVOKED', "endedAt" = timezone('utc', now()), "updatedAt" = timezone('utc', now()),
      "endedReason" = 'The document behind this badge is no longer approved.'
    WHERE "evidenceDocumentId" = NEW.id AND status = 'ACTIVE';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER verification_document_badge_revocation AFTER UPDATE OF "reviewStatus" ON public."VerificationDocument" FOR EACH ROW
  EXECUTE FUNCTION app_private.revoke_badges_for_invalid_evidence();

-- A different address is a different home: what was verified and confirmed for the old one no longer counts.
CREATE FUNCTION app_private.track_home_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  NEW."addressFingerprint" := app_private.address_key(NEW."addressLine1", NEW."addressLine2", NEW.city, NEW.state, NEW.zip);
  IF TG_OP = 'UPDATE' AND OLD."addressFingerprint" IS NOT NULL AND NEW."addressFingerprint" IS DISTINCT FROM OLD."addressFingerprint" THEN
    NEW."identityVersion" := OLD."identityVersion" + 1;
    NEW."ownershipVerificationStatus" := 'NOT_SUBMITTED';
    NEW."authorityAttestedAt" := NULL;
    NEW."authorityAttestedByUserId" := NULL;
    NEW."attestationVersion" := NULL;
    NEW."authorityAttestedIdentityVersion" := NULL;
    -- The old provider record belongs to the old address.
    IF NEW."providerPropertyId" IS NOT DISTINCT FROM OLD."providerPropertyId" THEN
      NEW."providerPropertyId" := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER home_identity BEFORE INSERT OR UPDATE OF "addressLine1", "addressLine2", city, state, zip, "addressFingerprint" ON public."SellerProperty"
  FOR EACH ROW EXECUTE FUNCTION app_private.track_home_identity();

CREATE FUNCTION app_private.end_deals_of_changed_home()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM app_private.end_invites(
    ARRAY(SELECT id FROM public."Invite" WHERE "propertyId" = NEW.id AND "endedAt" IS NULL),
    (CASE WHEN NEW."archivedAt" IS NOT NULL THEN 'HOME_ARCHIVED' ELSE 'HOME_CHANGED' END)::public."InviteEndReason",
    NEW."ownerUserId");
  RETURN NULL;
END;
$$;
CREATE TRIGGER home_change_ends_deals AFTER UPDATE ON public."SellerProperty" FOR EACH ROW
  WHEN (OLD."identityVersion" <> NEW."identityVersion" OR (OLD."archivedAt" IS NULL AND NEW."archivedAt" IS NOT NULL))
  EXECUTE FUNCTION app_private.end_deals_of_changed_home();

-- The last word on every new invite, whoever writes it.
CREATE FUNCTION app_private.admit_invite()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  buyer uuid := (SELECT "userId" FROM public."BuyerProfile" WHERE id = NEW."buyerProfileId");
  refusal text;
BEGIN
  -- An account that is being suspended finishes first. Otherwise it would end all open invites and miss this one.
  PERFORM 1 FROM public."User" WHERE id IN (NEW."sellerId", buyer) ORDER BY id FOR SHARE;
  PERFORM app_private.lock_pair(NEW."sellerId", buyer);
  -- An address change in progress finishes first, so no invite goes out for the old address.
  PERFORM 1 FROM public."SellerProperty" WHERE id = NEW."propertyId" FOR SHARE;
  -- An unanswered invite whose time is up must not stand in the way of a new one.
  PERFORM app_private.end_invites(ARRAY(
    SELECT id FROM public."Invite"
    WHERE "sellerId" = NEW."sellerId" AND "buyerProfileId" = NEW."buyerProfileId" AND "propertyId" = NEW."propertyId"
      AND "endedAt" IS NULL AND "acceptedAt" IS NULL AND "expiresAt" <= timezone('utc', now())), 'EXPIRED');
  refusal := app_private.invite_refusal(NEW."sellerId", NEW."buyerProfileId", NEW."propertyId");
  IF refusal IS NULL AND NOT EXISTS (
    SELECT 1 FROM app_private.ready_homes WHERE property_id = NEW."propertyId" AND version = NEW."propertyIdentityVersion"
  ) THEN
    refusal := 'HOME_NOT_READY';
  END IF;
  IF refusal IS NOT NULL THEN
    RAISE EXCEPTION 'Invite refused: %', refusal USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invite_admission BEFORE INSERT ON public."Invite" FOR EACH ROW EXECUTE FUNCTION app_private.admit_invite();

-- What the home looked like when it was offered. The conversation keeps showing this.
CREATE FUNCTION app_private.home_snapshot(p_property text)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'propertyIdentityVersion', home."identityVersion",
    'propertyType', home."propertyType",
    'addressLine1', home."addressLine1", 'addressLine2', home."addressLine2",
    'city', home.city, 'state', home.state, 'zip', home.zip,
    'location', concat_ws(', ',
      nullif(btrim(concat_ws(' ', home."addressLine1", home."addressLine2")), ''),
      nullif(btrim(home.city), ''), nullif(btrim(home.state), ''), nullif(btrim(home.zip), '')),
    'bedrooms', home.bedrooms, 'bathrooms', home.bathrooms,
    'squareFeet', home."squareFeet", 'lotSize', home."lotSize",
    'yearBuilt', home."yearBuilt", 'stories', home.stories, 'parkingSpaces', home."parkingSpaces", 'hoaMonthly', home."hoaMonthly",
    'condition', home.condition, 'features', home.features, 'price', home.price))
  FROM public."SellerProperty" home
  WHERE home.id = p_property;
$$;

-- An invite is also the first line of a conversation between its two people.
CREATE FUNCTION app_private.open_invite_conversation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  conversation uuid;
BEGIN
  INSERT INTO public."Conversation" ("inviteId", "propertySnapshot", "lastMessageAt", "createdAt", "updatedAt")
  VALUES (NEW.id, app_private.home_snapshot(NEW."propertyId"), NEW."sentAt", NEW."sentAt", NEW."sentAt")
  RETURNING id INTO conversation;
  INSERT INTO public."ConversationParticipant" ("conversationId", "userId", role, "createdAt")
  SELECT conversation, NEW."sellerId", 'SELLER'::public."ConversationParticipantRole", NEW."sentAt"
  UNION ALL
  SELECT conversation, "userId", 'BUYER', NEW."sentAt" FROM public."BuyerProfile" WHERE id = NEW."buyerProfileId";
  INSERT INTO public."Message" ("conversationId", "senderUserId", kind, "templateKey", "templateVersion", body, "clientMessageId", "createdAt")
  VALUES (conversation, NEW."sellerId", 'INVITE', NEW."openingTemplateKey", NEW."openingTemplateVersion", NEW.message, gen_random_uuid(), NEW."sentAt");
  RETURN NULL;
END;
$$;
CREATE TRIGGER invite_opens_conversation AFTER INSERT ON public."Invite" FOR EACH ROW EXECUTE FUNCTION app_private.open_invite_conversation();

-- Numbers every line of a conversation, without repeats or gaps, and has the last word on who may write.
CREATE FUNCTION app_private.admit_message()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  causer uuid := coalesce(NEW."senderUserId", NEW."actorUserId");
BEGIN
  PERFORM 1 FROM public."Conversation" WHERE id = NEW."conversationId" FOR NO KEY UPDATE;
  -- A repeated send keeps the number it has; the unique client id then answers it.
  SELECT seq INTO NEW.seq FROM public."Message"
  WHERE "conversationId" = NEW."conversationId" AND "clientMessageId" = NEW."clientMessageId";
  IF FOUND THEN
    RETURN NEW;
  END IF;
  -- Before the buyer has answered, the seller may only follow up with a prepared question.
  IF NEW.kind IN ('GUIDED', 'FREE_TEXT') AND NOT EXISTS (
    SELECT 1 FROM app_private.deals deal
    WHERE deal.conversation_id = NEW."conversationId" AND deal.hold IS NULL
      AND (deal.phase = 'OPEN' OR (deal.phase = 'WAITING' AND NEW.kind = 'GUIDED' AND NEW."senderUserId" = deal.seller_id))
  ) THEN
    RAISE EXCEPTION 'This conversation takes no messages now.' USING ERRCODE = '42501';
  END IF;
  UPDATE public."Conversation"
  SET "lastSeq" = "lastSeq" + 1, "lastMessageAt" = greatest("lastMessageAt", NEW."createdAt")
  WHERE id = NEW."conversationId"
  RETURNING "lastSeq" INTO NEW.seq;
  -- Whoever writes, replies to the invite or ends the chat has seen everything before it. What they do elsewhere, such as a new price
  -- or a yes to a tour on the page of all tours, says nothing about messages that still wait for them. To the other one it is news.
  -- What nobody did, such as an invite that ran out, is neither.
  UPDATE public."ConversationParticipant" SET
    "lastReadSeq" = CASE WHEN "userId" = causer AND (NEW.kind <> 'SYSTEM' OR NEW.event IN ('DEAL_ENDED', 'INVITE_ACCEPTED') OR NOT EXISTS (
      SELECT 1 FROM public."Message" line WHERE line."conversationId" = NEW."conversationId" AND line.seq > "lastReadSeq" AND line."senderUserId" <> causer
    )) THEN NEW.seq ELSE "lastReadSeq" END,
    "newsSeq" = CASE WHEN "userId" <> causer THEN NEW.seq ELSE "newsSeq" END
  WHERE "conversationId" = NEW."conversationId" AND causer IS NOT NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER message_admission BEFORE INSERT ON public."Message" FOR EACH ROW EXECUTE FUNCTION app_private.admit_message();

CREATE OR REPLACE FUNCTION app_private.preserve_message_evidence()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Messages cannot be hard-deleted.' USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(OLD) - 'moderationStatus') IS DISTINCT FROM (to_jsonb(NEW) - 'moderationStatus') THEN
    RAISE EXCEPTION 'Message evidence is immutable.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

-- A report is about a message, or about a buyer's page. What the page said then is kept by the server that shows it: an array of what
-- it said about each thing. One seller has at most one report about a buyer waiting.
ALTER TABLE public."MessageReport"
  ALTER COLUMN "conversationId" DROP NOT NULL,
  ALTER COLUMN "messageId" DROP NOT NULL,
  ALTER COLUMN "evidenceBodySnapshot" DROP NOT NULL,
  ADD COLUMN "buyerProfileId" text,
  ADD CONSTRAINT "MessageReport_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES public."BuyerProfile"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT "MessageReport_about_check" CHECK (CASE WHEN "buyerProfileId" IS NULL
    THEN "conversationId" IS NOT NULL AND "messageId" IS NOT NULL AND "evidenceBodySnapshot" IS NOT NULL
    ELSE "conversationId" IS NULL AND "messageId" IS NULL AND "evidenceBodySnapshot" IS NULL AND jsonb_typeof("evidenceContext") = 'array' END);
CREATE INDEX "MessageReport_buyerProfileId_idx" ON public."MessageReport"("buyerProfileId");
CREATE UNIQUE INDEX "MessageReport_waiting_profile_key" ON public."MessageReport"("reporterUserId", "buyerProfileId")
  WHERE "buyerProfileId" IS NOT NULL AND status IN ('OPEN', 'IN_REVIEW');

-- A report about a message keeps what the two wrote: the message, up to two that came after it, and before it as many as make seven
-- together, however old they are. earlierMessages says how many there were before those.
CREATE OR REPLACE FUNCTION app_private.capture_message_report_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  reported public."Message"%ROWTYPE;
  excerpt jsonb;
  earlier integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Message reports cannot be hard-deleted.' USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'OPEN';
    NEW."reviewedByUserId" := NULL;
    NEW."reviewedAt" := NULL;
    NEW.resolution := NULL;

    IF NEW."buyerProfileId" IS NOT NULL THEN
      SELECT buyer.user_id INTO NEW."reportedUserId" FROM app_private.active_buyers buyer
      WHERE buyer.profile_id = NEW."buyerProfileId" AND EXISTS (SELECT 1 FROM app_private.active_sellers seller WHERE seller.user_id = NEW."reporterUserId");
      IF NEW."reportedUserId" IS NULL THEN
        RAISE EXCEPTION 'Buyer report is unavailable.' USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;

    SELECT * INTO reported FROM public."Message" WHERE id = NEW."messageId" AND "conversationId" = NEW."conversationId";
    IF reported.id IS NULL OR reported."senderUserId" IS NULL OR reported."senderUserId" = NEW."reporterUserId" OR NOT EXISTS (
      SELECT 1 FROM public."ConversationParticipant" participant JOIN public."User" reporter ON reporter.id = participant."userId"
      WHERE participant."conversationId" = NEW."conversationId" AND participant."userId" = NEW."reporterUserId" AND reporter.status = 'ACTIVE'
    ) THEN
      RAISE EXCEPTION 'Message report is unavailable.' USING ERRCODE = '42501';
    END IF;

    WITH written AS (
      SELECT * FROM public."Message" WHERE "conversationId" = NEW."conversationId" AND "senderUserId" IS NOT NULL
    ), later AS (
      SELECT * FROM written WHERE seq > reported.seq ORDER BY seq LIMIT 2
    ), kept AS (
      SELECT * FROM later UNION ALL (SELECT * FROM written WHERE seq <= reported.seq ORDER BY seq DESC LIMIT 7 - (SELECT count(*) FROM later))
    )
    SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'messageId', kept.id, 'sender', CASE kept."senderUserId" WHEN NEW."reporterUserId" THEN 'REPORTER' ELSE 'REPORTED_USER' END, 'kind', kept.kind,
      'body', kept.body, 'createdAt', kept."createdAt", 'templateKey', kept."templateKey", 'templateVersion', kept."templateVersion",
      'moderationStatus', kept."moderationStatus")) ORDER BY kept.seq),
      (SELECT count(*) FROM written WHERE seq < (SELECT min(seq) FROM kept))
    INTO excerpt, earlier FROM kept;

    NEW."reportedUserId" := reported."senderUserId";
    NEW."evidenceBodySnapshot" := reported.body;
    NEW."evidenceContext" := jsonb_strip_nulls(jsonb_build_object(
      'messageKind', reported.kind, 'messageCreatedAt', reported."createdAt", 'templateKey', reported."templateKey", 'templateVersion', reported."templateVersion",
      'moderationStatus', reported."moderationStatus", 'surroundingMessages', excerpt, 'earlierMessages', earlier));
    RETURN NEW;
  END IF;

  IF (OLD.id, OLD."reporterUserId", OLD."reportedUserId", OLD."conversationId", OLD."messageId", OLD."buyerProfileId", OLD.category, OLD.details,
      OLD."evidenceBodySnapshot", OLD."evidenceContext", OLD."createdAt")
    IS DISTINCT FROM (NEW.id, NEW."reporterUserId", NEW."reportedUserId", NEW."conversationId", NEW."messageId", NEW."buyerProfileId", NEW.category, NEW.details,
      NEW."evidenceBodySnapshot", NEW."evidenceContext", NEW."createdAt") THEN
    RAISE EXCEPTION 'Message report evidence is immutable.' USING ERRCODE = '55000';
  END IF;
  IF NEW.status <> 'OPEN' AND NOT EXISTS (
    SELECT 1 FROM public."User" reviewer WHERE reviewer.id = NEW."reviewedByUserId" AND reviewer.status = 'ACTIVE' AND 'ADMIN' = ANY (reviewer.roles)
  ) THEN
    RAISE EXCEPTION 'Only an active admin may review message reports.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- A block ends whatever is open between the two. Taking it back allows new invites; it reopens nothing.
CREATE FUNCTION app_private.end_deals_of_blocked_pair()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM app_private.lock_pair(NEW."blockerUserId", NEW."blockedUserId");
  PERFORM app_private.end_invites(ARRAY(
    SELECT invite.id FROM public."Invite" invite
    JOIN public."BuyerProfile" buyer ON buyer.id = invite."buyerProfileId"
    WHERE invite."endedAt" IS NULL AND (
      (invite."sellerId" = NEW."blockerUserId" AND buyer."userId" = NEW."blockedUserId")
      OR (invite."sellerId" = NEW."blockedUserId" AND buyer."userId" = NEW."blockerUserId"))), 'BLOCKED', NEW."blockerUserId");
  RETURN NULL;
END;
$$;
CREATE TRIGGER user_block_ends_deals AFTER INSERT ON public."UserBlock" FOR EACH ROW EXECUTE FUNCTION app_private.end_deals_of_blocked_pair();

-- The two people of a conversation are always the seller and the buyer of its invite.
CREATE CONSTRAINT TRIGGER conversation_buyer_participant_follows_owner AFTER UPDATE OF "userId" ON public."BuyerProfile"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_conversation_participants();
CREATE CONSTRAINT TRIGGER conversation_participants_follow_invite AFTER UPDATE OF "sellerId", "buyerProfileId" ON public."Invite"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_conversation_participants();
CREATE CONSTRAINT TRIGGER conversation_participants_from_invite AFTER INSERT OR UPDATE OF "inviteId" ON public."Conversation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_conversation_participants();
CREATE CONSTRAINT TRIGGER conversation_participant_cardinality AFTER INSERT OR DELETE OR UPDATE OF "conversationId", "userId", role ON public."ConversationParticipant"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_conversation_participants();
ALTER TABLE public."Conversation" ENABLE TRIGGER conversation_updated_at;

-- A letter starts only in an open deal, and what it is about never changes. Over is over, and nobody agrees after the time to answer.
CREATE OR REPLACE FUNCTION app_private.validate_loi_binding()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD."inviteId", OLD."conversationId", OLD."buyerUserId", OLD."sellerUserId", OLD."propertyId", OLD."propertyIdentityVersion", OLD.attempt, OLD."propertySnapshot")
      IS DISTINCT FROM (NEW."inviteId", NEW."conversationId", NEW."buyerUserId", NEW."sellerUserId", NEW."propertyId", NEW."propertyIdentityVersion", NEW.attempt, NEW."propertySnapshot") THEN
      RAISE EXCEPTION 'LOI invite, participant, property, and snapshot bindings are immutable.' USING ERRCODE = '55000';
    END IF;
    IF OLD."closedAt" IS NOT NULL AND (OLD.status, OLD."closedReason", OLD."closedAt", OLD."currentRevisionId", OLD."currentSequence")
      IS DISTINCT FROM (NEW.status, NEW."closedReason", NEW."closedAt", NEW."currentRevisionId", NEW."currentSequence") THEN
      RAISE EXCEPTION 'A closed LOI negotiation stays as it ended.' USING ERRCODE = '55000';
    END IF;
    IF NEW.status = 'TERMS_ALIGNED' AND OLD.status <> 'TERMS_ALIGNED' AND NOT EXISTS (
      SELECT 1 FROM public."LoiRevision" WHERE id = NEW."currentRevisionId" AND "responseDeadline" > timezone('utc', now())
    ) THEN
      RAISE EXCEPTION 'The time to agree to this LOI revision is over.' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM app_private.deals deal
    JOIN public."Invite" invite ON invite.id = deal.invite_id
    WHERE deal.invite_id = NEW."inviteId" AND deal.conversation_id = NEW."conversationId"
      AND deal.buyer_id = NEW."buyerUserId" AND deal.seller_id = NEW."sellerUserId" AND deal.property_id = NEW."propertyId"
      AND invite."propertyIdentityVersion" = NEW."propertyIdentityVersion"
      AND deal.phase = 'OPEN' AND deal.hold IS NULL
  ) THEN
    RAISE EXCEPTION 'LOI negotiation binding is not an open deal.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Deals that were already over when the invites were moved above also close their letters.
SELECT app_private.close_letters(conversation.id, 'INVITE_NO_LONGER_ELIGIBLE')
FROM public."Conversation" conversation
JOIN public."Invite" invite ON invite.id = conversation."inviteId"
WHERE invite."endedAt" IS NOT NULL;

------------------------------------------------------------------------------------------------------
-- 12. Live updates: one private topic per person. Ids and the number of the line only; whoever listens fetches the rest.
------------------------------------------------------------------------------------------------------

CREATE FUNCTION app_private.send_hint(p_user uuid, p_kind text, p_conversation uuid DEFAULT NULL, p_seq integer DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  PERFORM realtime.send(jsonb_strip_nulls(jsonb_build_object('kind', p_kind, 'conversationId', p_conversation, 'seq', p_seq)), 'hint', 'user:' || p_user::text, true);
EXCEPTION
  -- A hint only saves waiting for the next look. It must never undo the change it reports.
  WHEN OTHERS THEN RAISE WARNING 'Live hint failed (SQLSTATE %).', SQLSTATE;
END;
$$;

CREATE FUNCTION app_private.hint_message()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    UPDATE public."Conversation"
    SET "moderationUpdatedAt" = greatest(timezone('utc', clock_timestamp())::timestamp(3), coalesce("moderationUpdatedAt" + interval '1 millisecond', '-infinity'::timestamp))
    WHERE id = NEW."conversationId";
  END IF;
  PERFORM app_private.send_hint("userId", 'message', "conversationId", CASE WHEN TG_OP = 'INSERT' THEN NEW.seq END)
  FROM public."ConversationParticipant" WHERE "conversationId" = NEW."conversationId";
  RETURN NULL;
END;
$$;
CREATE TRIGGER message_hint AFTER INSERT ON public."Message" FOR EACH ROW EXECUTE FUNCTION app_private.hint_message();
CREATE TRIGGER message_moderation_hint AFTER UPDATE OF "moderationStatus" ON public."Message" FOR EACH ROW
  WHEN (OLD."moderationStatus" IS DISTINCT FROM NEW."moderationStatus") EXECUTE FUNCTION app_private.hint_message();

-- Reading, muting or archiving in one window updates the person's other windows. What a new line changes here comes with that line's own hint.
CREATE FUNCTION app_private.hint_participant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM app_private.send_hint(NEW."userId", 'read', NEW."conversationId", CASE WHEN NEW."lastReadSeq" <> OLD."lastReadSeq" THEN NEW."lastReadSeq" END);
  RETURN NULL;
END;
$$;
CREATE TRIGGER participant_hint AFTER UPDATE OF "lastReadSeq", "mutedAt", "archivedSeq" ON public."ConversationParticipant"
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION app_private.hint_participant();

CREATE FUNCTION app_private.hint_notifications()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM app_private.send_hint(person."userId", 'notification') FROM (SELECT DISTINCT "userId" FROM changed) person;
  RETURN NULL;
END;
$$;
CREATE TRIGGER notification_insert_hint AFTER INSERT ON public."Notification" REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION app_private.hint_notifications();
CREATE TRIGGER notification_update_hint AFTER UPDATE ON public."Notification" REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION app_private.hint_notifications();

CREATE FUNCTION app_private.hint_letter()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM app_private.send_hint(person.id, 'loi', letter."conversationId")
  FROM public."LoiNegotiation" letter CROSS JOIN LATERAL (VALUES (letter."buyerUserId"), (letter."sellerUserId")) AS person(id)
  WHERE letter.id = NEW."negotiationId";
  RETURN NULL;
END;
$$;
CREATE TRIGGER loi_event_hint AFTER INSERT ON public."LoiEvent" FOR EACH ROW EXECUTE FUNCTION app_private.hint_letter();

-- A buyer opened an invite, and the seller's list says so. Reading on in the conversation is told to nobody.
CREATE FUNCTION app_private.hint_seen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM app_private.send_hint(NEW."sellerId", 'seen', conversation.id) FROM public."Conversation" conversation WHERE conversation."inviteId" = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER invite_seen_hint AFTER UPDATE OF "viewedAt" ON public."Invite" FOR EACH ROW
  WHEN (OLD."viewedAt" IS NULL AND NEW."viewedAt" IS NOT NULL) EXECUTE FUNCTION app_private.hint_seen();

CREATE POLICY "People receive their own hints" ON realtime.messages FOR SELECT TO authenticated
  USING (realtime.messages.extension = 'broadcast' AND (SELECT realtime.topic()) = 'user:' || (SELECT auth.uid())::text);

------------------------------------------------------------------------------------------------------
-- 13. Reviews nobody can finish: the new code leaves none behind, the old one did.
------------------------------------------------------------------------------------------------------

-- Papers for an address the home no longer has, without a kind or of one that proves nothing, or replaced by a newer one.
UPDATE public."VerificationDocument" paper SET "reviewStatus" = 'WITHDRAWN'
WHERE paper."reviewStatus" = 'PENDING' AND (
  paper."propertyId" IS NOT NULL AND (paper."ownershipEvidenceKind" IS NULL OR EXISTS (
    SELECT 1 FROM public."SellerProperty" home WHERE home.id = paper."propertyId" AND home."identityVersion" <> coalesce(paper."propertyIdentityVersion", 0)))
  OR paper."buyerProfileId" IS NOT NULL AND paper."documentType"::text NOT IN ('PRE_APPROVAL', 'VERIFIED_FUNDS', 'IDENTITY')
  OR EXISTS (
    SELECT 1 FROM public."VerificationDocument" newer
    WHERE newer."documentType" = paper."documentType" AND newer."reviewStatus" <> 'WITHDRAWN' AND (newer."uploadedAt", newer.id) > (paper."uploadedAt", paper.id)
      AND newer."buyerProfileId" IS NOT DISTINCT FROM paper."buyerProfileId" AND newer."propertyId" IS NOT DISTINCT FROM paper."propertyId"
      AND newer."propertyIdentityVersion" IS NOT DISTINCT FROM paper."propertyIdentityVersion" AND newer."ownershipEvidenceKind" IS NOT DISTINCT FROM paper."ownershipEvidenceKind"));

-- Without both papers no admin gets to see the home. Its seller has to see that one is missing.
UPDATE public."SellerProperty" home SET "ownershipVerificationStatus" = 'NOT_SUBMITTED'
WHERE home."ownershipVerificationStatus" = 'PENDING' AND (
  SELECT count(DISTINCT paper."ownershipEvidenceKind") FROM public."VerificationDocument" paper
  WHERE paper."propertyId" = home.id AND paper."propertyIdentityVersion" = home."identityVersion" AND paper."reviewStatus" IN ('PENDING', 'APPROVED')) < 2;

-- A paper was approved on one page and its badge given on another. Whoever never got the badge is decided again, for their newest paper.
UPDATE public."VerificationDocument" paper SET "reviewStatus" = 'PENDING', "reviewedAt" = NULL, "reviewedByUserId" = NULL
WHERE paper."reviewStatus" = 'APPROVED' AND paper."documentType"::text IN ('PRE_APPROVAL', 'VERIFIED_FUNDS', 'IDENTITY') AND paper."buyerProfileId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public."BuyerBadge" badge WHERE badge."evidenceDocumentId" = paper.id)
  AND NOT EXISTS (
    SELECT 1 FROM public."VerificationDocument" newer
    WHERE newer."buyerProfileId" = paper."buyerProfileId" AND newer."documentType" = paper."documentType" AND newer."reviewStatus" <> 'WITHDRAWN'
      AND (newer."uploadedAt", newer.id) > (paper."uploadedAt", paper.id));

------------------------------------------------------------------------------------------------------
-- 14. Areas: indexed shapes, and how much any two of them overlap.
------------------------------------------------------------------------------------------------------

CREATE TABLE public.service_area_shapes (
  service_area_id uuid NOT NULL,
  shape public.geometry(MultiPolygon, 4326) NOT NULL,
  CONSTRAINT service_area_shapes_pkey PRIMARY KEY (service_area_id),
  CONSTRAINT service_area_shapes_service_area_id_fkey FOREIGN KEY (service_area_id) REFERENCES public.service_areas(id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX service_area_shapes_shape_idx ON public.service_area_shapes USING gist (shape);

-- share: how much of the smaller of the two lies in both. An area overlaps itself fully.
CREATE TABLE public.service_area_overlaps (
  area_id uuid NOT NULL,
  other_id uuid NOT NULL,
  share real NOT NULL,
  CONSTRAINT service_area_overlaps_pkey PRIMARY KEY (area_id, other_id),
  CONSTRAINT service_area_overlaps_area_id_fkey FOREIGN KEY (area_id) REFERENCES public.service_areas(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT service_area_overlaps_other_id_fkey FOREIGN KEY (other_id) REFERENCES public.service_areas(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT service_area_overlaps_share_check CHECK (share > 0 AND share <= 1)
);
CREATE INDEX service_area_overlaps_other_id_idx ON public.service_area_overlaps (other_id);

-- Run this after every change to which areas are open or what they look like.
CREATE FUNCTION geography_admin.refresh_service_area_shapes()
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  loaded integer;
BEGIN
  DELETE FROM public.service_area_overlaps;
  DELETE FROM public.service_area_shapes;
  INSERT INTO public.service_area_shapes (service_area_id, shape)
  SELECT area.id, public.ST_Multi(public.ST_CollectionExtract(public.ST_MakeValid(
    public.ST_SetSRID(public.ST_GeomFromGeoJSON(version.geojson -> 'geometry'), 4326)), 3))
  FROM public.service_areas area
  JOIN public.service_area_geometry_versions version ON version.id = area.current_geometry_id
  WHERE area.active;
  GET DIAGNOSTICS loaded = ROW_COUNT;
  WITH simple AS MATERIALIZED (
    SELECT service_area_id AS id, public.ST_MakeValid(public.ST_SimplifyPreserveTopology(shape, 0.0003)) AS shape FROM public.service_area_shapes
  ), sized AS MATERIALIZED (
    SELECT id, shape, public.ST_Area(shape) AS size FROM simple
  ), pairs AS (
    SELECT one.id AS one_id, other.id AS other_id,
      least(1, public.ST_Area(public.ST_Intersection(one.shape, other.shape)) / nullif(least(one.size, other.size), 0)) AS share
    FROM sized one JOIN sized other ON one.id < other.id AND one.shape OPERATOR(public.&&) other.shape
  )
  INSERT INTO public.service_area_overlaps (area_id, other_id, share)
  SELECT id, id, 1 FROM sized
  UNION ALL SELECT one_id, other_id, share FROM pairs WHERE share >= 0.02
  UNION ALL SELECT other_id, one_id, share FROM pairs WHERE share >= 0.02;
  RETURN loaded;
END;
$$;

-- The release checks only looked at buyers through columns that moved, and refuse open places that are not part of the county's dataset.
DO $rewrite$
DECLARE
  target regprocedure;
  body text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'geography_admin.assert_la_county_activation_current(uuid)'::regprocedure,
    'geography_admin.rollback_la_county_communities(text)'::regprocedure,
    'geography_admin.rollback_service_area_dataset(text)'::regprocedure
  ] LOOP
    body := pg_get_functiondef(target);
    body := replace(body, 'buyer."visibilityStatus" = ''ACTIVE''', 'buyer.status = ''ACTIVE''');
    -- A published buyer needs one open place, whichever of theirs it is.
    body := regexp_replace(body, '\s+AND desired\.source = ''SELECTED''\s+AND desired\.is_primary = true', '', 'g');
    body := replace(body, 'AND 1 <> (', 'AND 0 = (');
    -- And a rollback stops only for a buyer who would have none left.
    body := regexp_replace(body, '(\s+\) THEN\s+RAISE EXCEPTION ''Rollback would deactivate)', ' GROUP BY buyer.id HAVING count(*) = (SELECT count(*)
      FROM public.buyer_desired_service_areas mine JOIN public.service_areas place ON place.id = mine.service_area_id WHERE mine.buyer_profile_id = buyer.id AND place.active)\1');
    -- Regions are Liber's own.
    body := replace(body, 'WHERE area.market_id = dataset_record.market_id AND area.active
        AND NOT EXISTS (', 'WHERE area.market_id = dataset_record.market_id AND area.active AND area.type <> ''region''
        AND NOT EXISTS (');
    IF body ~ 'visibilityStatus|is_primary|SELECTED' THEN
      RAISE EXCEPTION '% still uses a column that is gone.', target;
    END IF;
    IF target::text LIKE '%assert_la_county_activation_current%' AND body !~ 'area\.type <> ''region''' THEN
      RAISE EXCEPTION '% does not look as expected.', target;
    END IF;
    EXECUTE body;
  END LOOP;
END;
$rewrite$;

-- An older search for areas that nothing calls any more, and two indexes that no question uses.
DROP FUNCTION geography_admin.search_active_service_areas(text, text, integer);
DROP INDEX public.service_areas_search_terms_gin_idx;
DROP INDEX public.service_area_geometry_versions_area_sha_idx;

------------------------------------------------------------------------------------------------------
-- 15. Regions, and the names people use.
------------------------------------------------------------------------------------------------------

-- What people here call the larger parts of the county, such as the San Fernando Valley or the South Bay. A buyer who names one says
-- "anywhere in there", which five single places cannot say. A region is the sum of places Liber already has. Its outline is theirs put
-- together, so everything that goes by the shape of a place (search, matching, the map) works for it without a rule of its own. Which
-- place belongs where follows two official maps, see docs/sections/areas.md. One more region is the whole county.
--
-- Beside them stands what the county's list does not say about its places: the names people use for them or for a part of them, what is
-- in a ZIP code, and where to look for a place whose outline has its middle somewhere else.

ALTER TABLE public.service_areas
  DROP CONSTRAINT service_areas_type_check,
  ADD CONSTRAINT service_areas_type_check CHECK (type IN ('zip', 'city', 'neighborhood', 'region', 'custom')),
  ADD COLUMN lies_in text,
  ADD COLUMN middle_lat double precision,
  ADD COLUMN middle_lng double precision,
  ADD CONSTRAINT service_areas_middle_check CHECK ((middle_lat IS NULL) = (middle_lng IS NULL));

ALTER TABLE public.service_area_search_terms ADD COLUMN part_name text;

COMMENT ON COLUMN public.service_areas.lies_in IS 'What is in a ZIP code, as people say it: "Echo Park and Silver Lake".';
COMMENT ON COLUMN public.service_areas.middle_lat IS 'Where the pin stands. The stored center is only some point inside.';
COMMENT ON COLUMN public.service_area_search_terms.part_name IS 'As people write it, when it is the name of only a part of the place: "Belmont Shore" in 90803.';

CREATE FUNCTION geography_admin.la_county_regions()
RETURNS TABLE (slug text, label text, other_names text[], places text[])
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT region.slug, region.label, region.other_names, regexp_split_to_array(region.places, '\s+')
  FROM (VALUES
    ('los-angeles-county', 'Los Angeles County', ARRAY['la county', 'anywhere', 'everywhere', 'whole county', 'entire county', 'all of la',
      'all of los angeles', 'greater la', 'greater los angeles', 'la area', 'los angeles area']::text[], '*'), -- every place there is
    ('san-fernando-valley', 'San Fernando Valley', ARRAY['valley', 'the valley', 'sfv']::text[],
     'arleta burbank calabasas canoga-park chatsworth encino glendale granada-hills hidden-hills kagel-lopez-canyons lake-balboa
      lake-manor lakeview-terrace mission-hills north-hills north-hollywood northridge pacoima panorama-city porter-ranch reseda
      reseda-ranch san-fernando shadow-hills sherman-oaks studio-city sun-valley sunland sylmar tarzana toluca-lake
      toluca-terrace toluca-woods tujunga twin-lakes-oat-mountain universal-city valley-glen valley-village van-nuys
      west-chatsworth west-hills westhills winnetka woodland-hills'),
    ('westside-la', 'Westside LA', ARRAY['westside', 'west side', 'la westside']::text[],
     'bel-air beverly-crest beverly-hills beverlywood brentwood century-city cheviot-hills culver-city del-rey-los-angeles
      del-rey-unincorporated franklin-canyon ladera-heights mandeville-canyon mar-vista marina-del-rey marina-peninsula
      pacific-palisades palisades-highlands palms playa-del-rey playa-vista rancho-park santa-monica venice
      view-park-windsor-hills west-hollywood west-la west-los-angeles westchester westwood'),
    ('south-bay', 'South Bay', ARRAY['southbay']::text[],
     'carson del-aire el-camino-village el-segundo gardena harbor-city harbor-gateway-los-angeles harbor-gateway-unincorporated
      harbor-pines hawthorne hawthorne-unincorporated hermosa-beach inglewood la-rambla lawndale lennox lomita manhattan-beach
      palos-verdes-estates palos-verdes-peninsula rancho-palos-verdes redondo-beach rolling-hills rolling-hills-estates
      san-pedro torrance west-carson westfield-academy-hills wilmington wiseburn'),
    ('san-gabriel-valley', 'San Gabriel Valley', ARRAY['sgv']::text[],
     'alhambra altadena arcadia arcadia-unincorporated avocado-heights azusa azusa-unincorporated baldwin-park bassett bradbury
      claremont claremont-unincorporated covina covina-charter-oak covina-unincorporated diamond-bar duarte
      duarte-unincorporated east-covina east-pasadena el-monte el-monte-unincorporated glendora glendora-unincorporated
      hacienda-heights industry irwindale kinneloa-mesa la-canada-flintridge la-crescenta-montrose la-puente la-verne
      la-verne-unincorporated monrovia monrovia-unincorporated montebello monterey-park north-whittier northeast-san-gabriel
      padua-hills pasadena pellissier-village pomona pomona-unincorporated rosemead rowland-heights san-dimas san-gabriel
      san-jose-hills san-marino san-pasqual sierra-madre south-el-monte south-el-monte-unincorporated south-pasadena
      south-san-gabriel temple-city valinda walnut walnut-unincorporated west-covina west-puente-valley whittier-narrows'),
    ('santa-clarita-valley', 'Santa Clarita Valley', ARRAY['scv']::text[],
     'agua-dulce canyon-country castaic newhall placerita-canyon san-francisquito-canyon-bouquet-canyon sand-canyon
      santa-clarita saugus saugus-canyon-country stevenson-ranch val-verde valencia'),
    ('antelope-valley', 'Antelope Valley', ARRAY[]::text[],
     'acton anaverde bouquet-canyon del-sur desert-view-highlands east-lancaster elizabeth-lake hi-vista lake-hughes
      lake-los-angeles lancaster leona-valley littlerock littlerock-juniper-hills littlerock-pearblossom llano north-lancaster
      palmdale palmdale-unincorporated pearblossom-llano quartz-hill roosevelt south-antelope-valley south-edwards
      southeast-antelope-valley sun-village west-antelope-valley white-fence-farms'),
    ('gateway-cities', 'Gateway Cities', ARRAY['gateway', 'sela', 'southeast la', 'southeast la county']::text[],
     'artesia bandini-islands bell bell-gardens bellflower bixby-knolls central-long-beach cerritos cerritos-unincorporated
      commerce compton cudahy downey downtown-long-beach east-rancho-dominguez east-whittier eastside harbor-industrial
      hawaiian-gardens huntington-park la-habra-heights la-habra-heights-unincorporated la-mirada lakewood
      lakewood-unincorporated long-beach long-beach-unincorporated lynwood lynwood-unincorporated maywood midshore
      north-long-beach norwalk paramount pico-rivera rancho-dominguez santa-fe-springs signal-hill south-gate south-whittier
      southeast sunrise-village vernon walnut-park west-whittier-los-nietos westside whittier whittier-unincorporated wrigley'),
    ('central-la', 'Central LA', ARRAY['central los angeles']::text[],
     'brookside carthay chinatown country-club-park crestview downtown-los-angeles east-hollywood hancock-park
      historic-filipinotown hollywood hollywood-hills koreatown little-armenia little-bangladesh little-tokyo los-feliz melrose
      mid-city miracle-mile-los-angeles miracle-mile-unincorporated park-la-brea pico-union south-carthay sycamore-square
      temple-beaudry thai-town westlake wholesale-district wilshire-center'),
    ('eastside-la', 'Eastside LA', ARRAY['eastside', 'east side', 'northeast la', 'northeast los angeles', 'nela']::text[],
     'angelino-heights atwater-village boyle-heights eagle-rock east-los-angeles echo-park el-sereno elysian-park elysian-valley
      glassell-park highland-park lincoln-heights mt-washington silverlake university-hills'),
    ('south-la', 'South LA', ARRAY['south los angeles', 'south central', 'south central la']::text[],
     'adams-normandie alsace athens-village athens-westmont baldwin-hills cadillac-corning central-los-angeles
      century-palms-cove cloverdale-cochran crenshaw-district exposition exposition-park faircrest-heights figueroa-park-square
      florence-firestone-los-angeles florence-firestone-unincorporated gramercy-place green-meadows harvard-heights harvard-park
      hyde-park jefferson-park lafayette-square leimert-park longwood manchester-square regent-square reynier-village rosewood
      rosewood-east-gardena rosewood-west-rancho-dominguez south-park st-elmo-village university-park vermont-knolls
      vermont-square vermont-vista vernon-central victoria-park view-heights view-park-windsor-hills watts wellington-square
      west-adams west-rancho-dominguez west-vernon willowbrook'),
    ('palos-verdes', 'Palos Verdes Peninsula', ARRAY['palos verdes', 'pv', 'pv peninsula']::text[],
     'palos-verdes-estates palos-verdes-peninsula rancho-palos-verdes rolling-hills rolling-hills-estates
      westfield-academy-hills')
  ) AS region(slug, label, other_names, places)
$$;

-- Names people use that the county's list does not have: other names for all of a place, and names of only a part of it. Each was
-- compared with the points that the USGS and OpenStreetMap give for it.
CREATE FUNCTION geography_admin.la_county_names()
RETURNS TABLE (slug text, name text, is_part boolean)
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT listed.slug, called.name, called.is_part
  FROM (VALUES
    ('san-fernando-valley', '', 'West Valley, East Valley'), ('south-bay', '', 'Beach Cities, Harbor Area'), ('agoura-hills', 'Agoura', ''),
    ('angelino-heights', 'Angeleno Heights', ''), ('athens-westmont', '', 'West Athens'), ('azusa-unincorporated', 'Citrus', ''),
    ('baldwin-hills', '', 'Baldwin Village, Baldwin Vista, Village Green'),
    ('beverly-hills', 'Bev Hills', 'Trousdale Estates, Trousdale, Beverly Hills Flats'),
    ('brentwood', '', 'Brentwood Park, Brentwood Glen, Brentwood Village, Crestwood Hills'), ('calabasas', '', 'Calabasas Highlands, Calabasas Park'),
    ('carson', '', 'Dominguez Hills'), ('chatsworth', '', 'Monteria Estates'), ('claremont', '', 'Claremont Village, Claraboya'),
    ('compton', '', 'Richland Farms'), ('covina-charter-oak', 'Charter Oak', ''),
    ('culver-city', 'Culver', 'Fox Hills, Blair Hills, Carlson Park, Sunkist Park, Culver Crest, Downtown Culver City, Hayden Tract'),
    ('downtown-los-angeles', '', 'Bunker Hill, Financial District, Historic Core, Civic Center, Jewelry District'),
    ('east-hollywood', '', 'Virgil Village'), ('east-los-angeles', 'ELA', 'City Terrace, Belvedere, Maravilla, Eastmont'),
    ('east-pasadena', '', 'Chapman Woods'), ('east-rancho-dominguez', 'East Compton', ''), ('echo-park', '', 'Elysian Heights'),
    ('el-camino-village', 'Alondra Park', ''), ('elysian-valley', 'Frogtown', ''), ('encino', '', 'Amestoy Estates, Encino Hills, Encino Village'),
    ('florence-firestone-unincorporated', 'Florence-Graham', ''), ('gardena', '', 'Strawberry Park'),
    ('granada-hills', '', 'Knollwood, Balboa Highlands'), ('hancock-park', '', 'Windsor Square'), ('hawthorne', '', 'Hollyglen, Holly Glen'),
    ('hermosa-beach', 'Hermosa', ''), ('highland-park', '', 'Garvanza'), ('historic-filipinotown', 'HiFi, Filipinotown', ''),
    ('hollywood', '', 'Franklin Village'),
    ('hollywood-hills', '', 'Nichols Canyon, Beachwood Canyon, Mount Olympus, Outpost Estates, Whitley Heights, Hollywood Dell, Hollywoodland, Hollywood Heights, Cahuenga Pass, Lake Hollywood'),
    ('kagel-lopez-canyons', '', 'Kagel Canyon, Lopez Canyon'), ('la-canada-flintridge', '', 'Altacanyada, Flintridge'),
    ('la-crescenta-montrose', 'Crescenta Valley', ''), ('lake-manor', 'Chatsworth Lake Manor', ''), ('lakeview-terrace', 'Lake View Terrace', ''),
    ('littlerock-juniper-hills', '', 'Juniper Hills'), ('long-beach', 'LBC', ''),
    ('malibu', '', 'Point Dume, Broad Beach, Zuma Beach, Malibu Colony, Malibu Beach, Malibu West, Trancas, Paradise Cove, Carbon Beach, Big Rock'),
    ('manhattan-beach', '', 'El Porto, Sand Section, Hill Section, Tree Section, Manhattan Village'), ('mar-vista', '', 'Westdale'),
    ('melrose', '', 'Melrose Hill'), ('mid-city', '', 'Picfair Village'), ('northeast-san-gabriel', 'East San Gabriel', ''),
    ('northridge', '', 'Sherwood Forest, Northridge Estates'), ('palms', '', 'Westside Village'), ('pearblossom-llano', '', 'Pearblossom'),
    ('rancho-palos-verdes', '', 'Portuguese Bend, Miraleste, Eastview'), ('redondo-beach', 'Redondo', ''), ('san-dimas', '', 'Via Verde'),
    ('san-jose-hills', 'South San Jose Hills', ''), ('santa-catalina-island', '', 'Two Harbors'),
    ('santa-clarita', '', 'Valencia, Saugus, Newhall, Canyon Country'), ('santa-monica', 'SaMo', ''), ('shadow-hills', '', 'Stonehurst'),
    ('sherman-oaks', '', 'Chandler Estates, Longridge Estates'), ('silverlake', '', 'Sunset Junction, Moreno Highlands'),
    ('south-gate', '', 'Hollydale'), ('south-pasadena', 'South Pas', ''), ('stevenson-ranch', '', 'Westridge'),
    ('studio-city', '', 'Colfax Meadows, Fryman Canyon, Silver Triangle'), ('sun-valley', '', 'La Tuna Canyon'), ('sunland', 'Sunland-Tujunga', ''),
    ('tarzana', '', 'Melody Acres'), ('tujunga', 'Sunland-Tujunga', ''),
    ('twin-lakes-oat-mountain', '', 'Twin Lakes, Oat Mountain, Deer Lake Highlands'), ('venice', '', 'Oakwood, Venice Canals'),
    ('west-los-angeles', 'WLA', 'Sawtelle, Sawtelle Japantown, Little Osaka'), ('westchester', '', 'Kentwood, Loyola Village'),
    ('westlake', '', 'MacArthur Park'), ('westlake-village', '', 'First Neighborhood'),
    ('westwood', '', 'Westwood Village, Holmby Hills, Tehrangeles, Comstock Hills, Westwood Hills, UCLA'),
    ('wholesale-district', '', 'Arts District, Skid Row, Fashion District, Flower District'), ('90003', '', 'Broadway-Manchester'),
    ('90004', '', 'Larchmont, Larchmont Village'), ('90005', '', 'Fremont Place'), ('90011', '', 'Historic South-Central, Central-Alameda'),
    ('90015', '', 'South Park DTLA'), ('90019', '', 'Arlington Heights, Little Ethiopia, Oxford Square, Wilshire Vista'),
    ('90027', '', 'Franklin Hills'), ('90031', '', 'Montecito Heights'), ('90032', '', 'Rose Hill'), ('90034', '', 'Castle Heights'),
    ('90035', '', 'Pico-Robertson, South Robertson, SoRo'), ('90036', '', 'Fairfax, Fairfax District, Mid-Wilshire'), ('90042', '', 'Hermon'),
    ('90043', '', 'Park Mesa Heights'), ('90046', '', 'Laurel Canyon, Hollywood Hills West'), ('90047', '', 'Chesterfield Square, Gramercy Park'),
    ('90048', '', 'Beverly Grove, Carthay Circle'), ('90065', '', 'Cypress Park'), ('90069', '', 'Sunset Strip, Bird Streets'),
    ('90077', '', 'Beverly Glen'), ('90210', '', 'Beverly Hills Post Office, BHPO, Benedict Canyon, Beverly Park'),
    ('90263', '', 'Pepperdine University'), ('90265', '', 'Topanga Beach, Latigo Canyon, Corral Canyon, Sunset Mesa'),
    ('90272', '', 'Castellammare, Huntington Palisades, Alphabet Streets, Marquez Knolls'),
    ('90277', '', 'South Redondo, Hollywood Riviera, Riviera Village'), ('90278', '', 'North Redondo'),
    ('90290', '', 'Topanga, Topanga Canyon, Fernwood, Sylvia Park'), ('90292', '', 'Silver Strand'), ('90302', '', 'North Inglewood, Fairview Heights'),
    ('90305', '', 'Morningside Park'), ('90401', '', 'Downtown Santa Monica'), ('90402', '', 'North of Montana, Rustic Canyon, Santa Monica Canyon'),
    ('90405', '', 'Ocean Park, Sunset Park'), ('90501', '', 'Old Torrance, Old Town Torrance'), ('90504', '', 'North Torrance'),
    ('90505', '', 'Walteria, South Torrance, Southwood'), ('90601', '', 'Rose Hills, Uptown Whittier'), ('90605', '', 'Friendly Hills'),
    ('90731', '', 'Point Fermin'), ('90802', '', 'Alamitos Beach, East Village'),
    ('90803', '', 'Belmont Shore, Naples, Alamitos Bay, Bluff Park, Marina Pacifica'), ('90804', '', 'Rose Park, Zaferia'),
    ('90806', '', 'Cambodia Town'), ('90807', '', 'California Heights, Cal Heights, Los Cerritos, Virginia Country Club'),
    ('90808', '', 'Lakewood Village'), ('90813', '', 'Willmore City, Willmore'),
    ('90814', '', 'Belmont Heights, Bluff Heights, Rose Park South, Alamitos Heights'), ('90815', '', 'Los Altos, Park Estates, Bixby Hill'),
    ('91006', '', 'Mayflower Village, North El Monte, Highland Oaks, Santa Anita Oaks'), ('91007', '', 'Santa Anita Village, West Arcadia'),
    ('91020', '', 'Verdugo City'), ('91101', '', 'Downtown Pasadena, Playhouse District'), ('91103', '', 'Linda Vista'),
    ('91104', '', 'Bungalow Heaven, Historic Highlands'), ('91105', '', 'San Rafael Hills, Old Pasadena, Old Town Pasadena'),
    ('91106', '', 'Madison Heights, Oak Knoll'), ('91107', '', 'Hastings Ranch, Lamanda Park'), ('91201', '', 'Kenneth Village, Riverside Rancho'),
    ('91203', '', 'Downtown Glendale'), ('91205', '', 'Adams Hill, Adams Square'), ('91206', '', 'Chevy Chase Canyon, Glenoaks Canyon, Emerald Isle'),
    ('91207', '', 'Rossmoyne'), ('91208', '', 'Verdugo Woodlands, Sparr Heights'), ('91214', '', 'Crescenta Highlands, Briggs Terrace'),
    ('91301', '', 'Old Agoura, Morrison Ranch, Malibou Lake, Malibu Lake, Cornell, Seminole Springs'), ('91302', '', 'Monte Nido'),
    ('91350', '', 'Plum Canyon'), ('91354', '', 'Tesoro del Valle, Copper Hill'), ('91355', '', 'Bridgeport'),
    ('91367', '', 'Warner Center, Walnut Acres, Carlton Terrace'), ('91384', '', 'Hasley Canyon, Hasley Hills'),
    ('91387', '', 'Fair Oaks Ranch, Mint Canyon'), ('91390', '', 'Green Valley, Sleepy Valley'), ('91502', '', 'Downtown Burbank'),
    ('91505', '', 'Magnolia Park, Media District'), ('91506', '', 'Rancho Equestrian, Burbank Rancho'), ('91601', '', 'NoHo Arts District'),
    ('91722', '', 'Vincent'), ('91759', '', 'Mt. Baldy, Mount Baldy'), ('91766', '', 'Phillips Ranch'), ('91767', '', 'North Pomona'),
    ('91768', '', 'Ganesha Hills'), ('91791', '', 'South Hills'), ('91792', '', 'Woodside Village'), ('92397', '', 'Big Pines'),
    ('93243', '', 'Gorman'), ('93532', '', 'Three Points'), ('93536', '', 'Antelope Acres, West Lancaster'), ('93551', '', 'Rancho Vista'),
    ('93553', '', 'Valyermo')
  ) AS listed(slug, other_names, parts)
  CROSS JOIN LATERAL (
    SELECT regexp_split_to_table(listed.other_names, ', '), false WHERE listed.other_names <> ''
    UNION ALL SELECT regexp_split_to_table(listed.parts, ', '), true WHERE listed.parts <> ''
  ) AS called(name, is_part)
$$;

-- What is in each ZIP code: the name its mail goes by, and in Los Angeles the neighborhood, or two of them.
CREATE FUNCTION geography_admin.la_county_zip_codes()
RETURNS TABLE (zip text, lies_in text)
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT regexp_split_to_table(listed.zips, ' '), listed.name
  FROM (VALUES
    ('Acton', '93510'), ('Agoura Hills', '91301'), ('Agua Dulce and Green Valley', '91390'), ('Alhambra', '91801 91803'), ('Altadena', '91001'),
    ('Arcadia', '91006 91007'), ('Artesia', '90701'), ('Athens-Westmont', '90044'), ('Athens-Westmont and Gramercy Place', '90047'),
    ('Atwater Village and Silver Lake', '90039'), ('Avalon', '90704'), ('Avocado Heights and Bassett', '91746'), ('Azusa', '91702'),
    ('Baldwin Hills and Crenshaw District', '90016'), ('Baldwin Hills and Leimert Park', '90008'), ('Baldwin Park and Irwindale', '91706'),
    ('Bel Air', '90077'), ('Bell Gardens, Bell and Cudahy', '90201'), ('Bellflower', '90706'), ('Beverly Grove and Carthay', '90048'),
    ('Beverly Hills', '90210 90211 90212'), ('Boyle Heights', '90033'), ('Boyle Heights and East Los Angeles', '90023'), ('Bradbury', '91008'),
    ('Brentwood', '90049'), ('Burbank', '91501 91502 91504 91505 91506'), ('Calabasas and Hidden Hills', '91302'), ('Canoga Park', '91303'),
    ('Canyon Country', '91351 91387'), ('Carson', '90745 90746 90747'), ('Castaic', '91384'), ('Century City', '90067'), ('Cerritos', '90623 90703'),
    ('Chatsworth', '91311'), ('Cheviot Hills and Rancho Park', '90064'), ('Chinatown and Downtown Los Angeles', '90012'), ('Claremont', '91711'),
    ('Commerce', '90040'), ('Compton', '90220 90221'), ('Compton and Willowbrook', '90222'), ('Covina', '91722 91723 91724'),
    ('Culver City', '90230 90232'), ('Diamond Bar', '91765'), ('Downey', '90240 90241 90242'),
    ('Downtown Los Angeles', '90013 90014 90021 90071 90079'), ('Downtown Los Angeles and Pico-Union', '90015'), ('Duarte', '91010'),
    ('Eagle Rock', '90041'), ('East Hollywood', '90029'), ('East Los Angeles', '90022 90063'), ('Echo Park and Silver Lake', '90026'),
    ('El Monte', '91731 91732'), ('El Segundo', '90245'), ('El Sereno', '90032'), ('Encino', '91316 91436'),
    ('Florence-Firestone', '90001 90003 90052'), ('Gardena', '90247 90249'), ('Glassell Park and Mt. Washington', '90065'),
    ('Glendale', '91046 91201 91202 91203 91204 91205 91206 91207 91208 91210'), ('Glendora', '91740 91741'), ('Gorman', '93243'),
    ('Granada Hills', '91344'), ('Hacienda Heights', '91745'), ('Hancock Park and Koreatown', '90010'), ('Hancock Park and Little Bangladesh', '90020'),
    ('Harbor City', '90710'), ('Harbor Gateway and Carson', '90248'), ('Hawaiian Gardens', '90630 90716'), ('Hawthorne', '90250'),
    ('Hermosa Beach', '90254'), ('Highland Park', '90042'), ('Hollywood', '90028'), ('Hollywood Hills', '90068'),
    ('Hollywood Hills and Hollywood', '90046'), ('Huntington Park', '90255'), ('Hyde Park and View Park-Windsor Hills', '90043'),
    ('Inglewood', '90301 90302 90303 90305'), ('Koreatown', '90005'), ('La Cañada Flintridge', '91011'), ('La Crescenta and Glendale', '91214'),
    ('La Habra Heights', '90631'), ('La Mirada', '90638 90639'), ('La Puente and Valinda', '91744'), ('La Verne', '91750'), ('Ladera Heights', '90056'),
    ('Lake Balboa and Van Nuys', '91406'), ('Lake Hughes', '93532'), ('Lake Los Angeles', '93591'), ('Lakewood', '90712 90713 90715'),
    ('Lancaster', '93534 93535 93560'), ('Lancaster and Quartz Hill', '93536'), ('Lawndale', '90260'), ('Lennox', '90304'),
    ('Lincoln Heights', '90031'), ('Littlerock', '93543'), ('Llano', '93544'), ('Lomita', '90717'),
    ('Long Beach', '90740 90802 90803 90804 90805 90806 90807 90808 90813 90814 90815 90822 90831 90840'), ('Long Beach and Carson', '90810'),
    ('Los Feliz', '90027'), ('Lynwood', '90262'), ('Malibu', '90263 90265'), ('Manhattan Beach', '90266'), ('Mar Vista', '90066'),
    ('Marina del Rey', '90292'), ('Maywood', '90270'), ('Melrose and Hancock Park', '90004'), ('Melrose and Hollywood', '90038'),
    ('Melrose and Miracle Mile', '90036'), ('Mid-City', '90019'), ('Mission Hills', '91345'), ('Monrovia', '91016'), ('Montebello', '90640'),
    ('Monterey Park', '91754 91755'), ('Montrose', '91020'), ('Mt. Baldy', '91759'), ('Newhall', '91321'), ('North Hills', '91343'),
    ('North Hollywood', '91601 91605 91606'), ('Northridge', '91324 91325 91330'), ('Norwalk', '90650'), ('Pacific Palisades', '90272'),
    ('Pacoima and Arleta', '91331'), ('Palmdale', '93550 93551 93552'), ('Palms', '90034'), ('Palos Verdes Peninsula', '90274'),
    ('Panorama City', '91402'), ('Paramount', '90723'), ('Pasadena', '91101 91103 91104 91105 91106 91107 91125'), ('Pearblossom', '93553'),
    ('Pico Rivera', '90660'), ('Pico-Robertson and Beverlywood', '90035'), ('Pico-Union and Koreatown', '90006'), ('Playa Vista', '90094'),
    ('Playa del Rey', '90293'), ('Pomona', '91709 91766 91767 91768'), ('Porter Ranch', '91326'), ('Rancho Palos Verdes', '90275'),
    ('Redondo Beach', '90277 90278'), ('Reseda', '91335'), ('Rosemead', '91770'), ('Rowland Heights', '91748'), ('San Dimas', '91773'),
    ('San Fernando', '91340'), ('San Gabriel', '91775 91776'), ('San Marino', '91108'), ('San Pedro', '90731 90732'), ('Santa Fe Springs', '90670'),
    ('Santa Monica', '90401 90402 90403 90404 90405'), ('Saugus', '91350'), ('Sherman Oaks', '91403 91423'), ('Sierra Madre', '91024'),
    ('Signal Hill', '90755'), ('South El Monte', '91733'), ('South Gate', '90280'), ('South Pasadena', '91030'), ('South Whittier', '90604'),
    ('Stevenson Ranch', '91381'), ('Studio City', '91604'), ('Sun Valley', '91352'), ('Sunland and Shadow Hills', '91040'), ('Sylmar', '91342'),
    ('Tarzana', '91356'), ('Temple City', '91780'), ('Toluca Lake', '91602'), ('Topanga', '90290'), ('Torrance', '90501 90503 90504 90505 90506'),
    ('Tujunga', '91042'), ('Universal City', '91608'), ('University Park', '90007 90089'), ('Valencia', '91354 91355'),
    ('Valley Glen and Sherman Oaks', '91401'), ('Valley Village and North Hollywood', '91607'), ('Valyermo', '93563'), ('Van Nuys', '91405'),
    ('Van Nuys and Sherman Oaks', '91411'), ('Venice', '90291'), ('Vernon', '90058'), ('Vernon Central', '90011'), ('Walnut', '91789'),
    ('Watts and Florence-Firestone', '90002'), ('West Adams and Exposition Park', '90018'), ('West Carson', '90502'),
    ('West Covina', '91790 91791 91792'), ('West Hills', '91307'), ('West Hills and Canoga Park', '91304'), ('West Hollywood', '90069'),
    ('West Los Angeles', '90025 90073'), ('West Vernon', '90062'), ('West Vernon and South Park', '90037'), ('West Whittier-Los Nietos', '90606'),
    ('Westchester', '90045'), ('Westlake', '90017 90057'), ('Westlake Village', '91361 91362'), ('Westwood', '90024 90095'),
    ('Whittier', '90601 90602 90603'), ('Whittier and South Whittier', '90605'), ('Willowbrook and Century Palms/Cove', '90061'),
    ('Willowbrook and Watts', '90059'), ('Wilmington', '90744'), ('Winnetka', '91306'), ('Woodland Hills', '91364 91367 91371'), ('Wrightwood', '92397')
  ) AS listed(name, zips)
$$;

-- Where people look for a place when the middle of its outline lies elsewhere: more than two kilometers from the town, as the USGS
-- has it, or outside. The middle of Los Angeles lies in the hills, so the point is one south of downtown, and the county shares it.
-- The ZIP codes are mostly desert, harbor or empty island: there it is where the homes are.
CREATE FUNCTION geography_admin.la_county_towns()
RETURNS TABLE (slug text, lng double precision, lat double precision)
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  VALUES
    ('los-angeles', -118.29::double precision, 34.02::double precision), ('los-angeles-county', -118.29, 34.02),
    ('agoura-hills', -118.7745, 34.1364), ('bel-air', -118.4487, 34.0833), ('brentwood', -118.4740, 34.0520), ('carson', -118.2820, 33.8314),
    ('castaic', -118.6229, 34.4889), ('claremont', -117.7198, 34.0967), ('del-sur', -118.2887, 34.6897), ('diamond-bar', -117.8103, 34.0286),
    ('duarte', -117.9773, 34.1395), ('glendale', -118.2551, 34.1425), ('glendora', -117.8654, 34.1361), ('granada-hills', -118.5232, 34.2647),
    ('hi-vista', -117.7773, 34.7350), ('hollywood', -118.3268, 34.0983), ('industry', -117.9587, 34.0197), ('irwindale', -117.9354, 34.1070),
    ('la-verne', -117.7678, 34.1008), ('lake-hughes', -118.4454, 34.6769), ('lake-los-angeles', -117.8281, 34.6125), ('lancaster', -118.1368, 34.6980),
    ('llano', -117.8179, 34.5058), ('long-beach', -118.1892, 33.7670), ('monrovia', -117.9990, 34.1481), ('north-hollywood', -118.3790, 34.1722),
    ('rancho-palos-verdes', -118.3870, 33.7445), ('rolling-hills-estates', -118.3581, 33.7878), ('roosevelt', -118.0056, 34.7194),
    ('rowland-heights', -117.9054, 33.9761), ('santa-clarita', -118.5426, 34.3917), ('santa-fe-springs', -118.0854, 33.9472),
    ('south-gate', -118.2120, 33.9547), ('van-nuys', -118.4490, 34.1867), ('west-covina', -117.9390, 34.0686),
    ('90704', -118.3278, 33.3428), ('90802', -118.1800, 33.7655), ('91384', -118.6229, 34.4889), ('93535', -118.0800, 34.6950), ('93536', -118.2200, 34.6800)
$$;

-- Writes the three lists above to the places they are about. Doing it twice changes nothing.
CREATE FUNCTION geography_admin.describe_la_county_places()
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  county_id uuid;
  forest public.geometry;
  missing text;
BEGIN
  SELECT id INTO STRICT county_id FROM public.markets WHERE jurisdiction_geoid = '06037' AND active FOR NO KEY UPDATE;
  SELECT string_agg(DISTINCT named.slug, ', ') INTO missing
  FROM (
    SELECT slug FROM geography_admin.la_county_names()
    UNION ALL SELECT zip FROM geography_admin.la_county_zip_codes()
    UNION ALL SELECT slug FROM geography_admin.la_county_towns()
  ) named
  WHERE NOT EXISTS (SELECT 1 FROM public.service_areas place WHERE place.market_id = county_id AND place.slug = named.slug AND place.active);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'These places are not open: %', missing USING ERRCODE = '23514';
  END IF;

  DELETE FROM public.service_area_search_terms WHERE market_id = county_id AND source = 'liber-names';
  INSERT INTO public.service_area_search_terms (market_id, service_area_id, term_normalized, part_name, term_kind, source, reviewed_at)
  SELECT county_id, place.id, btrim(regexp_replace(lower(named.name), '[^a-z0-9]+', ' ', 'g')) COLLATE "C", CASE WHEN named.is_part THEN named.name END,
    'LIBER_REVIEWED_ALIAS', 'liber-names', '2026-12-24T00:00:00Z'
  FROM geography_admin.la_county_names() named
  JOIN public.service_areas place ON place.market_id = county_id AND place.slug = named.slug AND place.active
  ON CONFLICT (market_id, term_normalized, service_area_id) DO NOTHING;

  UPDATE public.service_areas place SET lies_in = listed.lies_in FROM geography_admin.la_county_zip_codes() listed
  WHERE place.market_id = county_id AND place.type = 'zip' AND place.slug = listed.zip AND place.lies_in IS DISTINCT FROM listed.lies_in;
  SELECT string_agg(slug, ', ' ORDER BY slug) INTO missing FROM public.service_areas WHERE market_id = county_id AND active AND type = 'zip' AND lies_in IS NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Nothing says what is in these ZIP codes: %', missing USING ERRCODE = '23514';
  END IF;

  -- The middle of the outline, or some point inside when that lies outside. Some ZIP codes are mostly national forest, where nobody
  -- lives: there it is the middle of the rest.
  SELECT public.ST_Union(own.shape) INTO forest
  FROM public.service_area_shapes own JOIN public.service_areas place ON place.id = own.service_area_id
  WHERE place.market_id = county_id AND place.slug IN ('angeles-national-forest-los-angeles', 'angeles-national-forest-unincorporated');
  UPDATE public.service_areas place SET middle_lng = public.ST_X(middle.point), middle_lat = public.ST_Y(middle.point)
  FROM public.service_area_shapes own
  JOIN public.service_areas described ON described.id = own.service_area_id
  LEFT JOIN geography_admin.la_county_towns() town ON town.slug = described.slug
  CROSS JOIN LATERAL (SELECT CASE WHEN described.type = 'zip' THEN public.ST_Difference(own.shape, forest) ELSE own.shape END AS shape) outside
  CROSS JOIN LATERAL (SELECT CASE WHEN public.ST_Area(outside.shape) > public.ST_Area(own.shape) / 20 THEN outside.shape ELSE own.shape END AS shape) settled
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN town.slug IS NOT NULL THEN public.ST_SetSRID(public.ST_MakePoint(town.lng, town.lat), 4326)
      WHEN public.ST_Covers(settled.shape, public.ST_Centroid(settled.shape)) THEN public.ST_Centroid(settled.shape)
      ELSE public.ST_PointOnSurface(settled.shape)
    END AS point
  ) middle
  WHERE place.id = own.service_area_id AND place.market_id = county_id;
END;
$$;

-- Builds the regions from the current outlines of their places, the shapes matching goes by, and what is said about every place.
-- Run it after every change to a place or to the lists above. Doing it twice changes nothing.
CREATE FUNCTION geography_admin.build_la_county_regions()
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  county public.markets%ROWTYPE;
  region record;
  outline public.geometry;
  middle public.geometry;
  made_of text;
  version_name text;
  feature jsonb;
  region_id uuid;
  version_id uuid;
  missing text;
  built integer := 0;
  source_page constant text := 'https://arcgis.gis.lacounty.gov/arcgis/rest/services/DRP/GISNET_Public/MapServer/416';
BEGIN
  SELECT * INTO STRICT county FROM public.markets WHERE jurisdiction_geoid = '06037' AND active FOR NO KEY UPDATE;
  PERFORM pg_advisory_xact_lock(hashtextextended('service-area-activation:' || county.id::text, 0));

  FOR region IN SELECT * FROM geography_admin.la_county_regions() LOOP
    SELECT string_agg(wanted.slug, ', ' ORDER BY wanted.slug) INTO missing
    FROM unnest(region.places) AS wanted(slug)
    WHERE wanted.slug <> '*' AND NOT EXISTS (
      SELECT 1 FROM public.service_areas place
      WHERE place.market_id = county.id AND place.slug = wanted.slug AND place.active AND place.type IN ('city', 'neighborhood') AND place.current_geometry_id IS NOT NULL
    );
    IF missing IS NOT NULL THEN
      RAISE EXCEPTION '% needs places that are not open: %', region.label, missing USING ERRCODE = '23514';
    END IF;

    SELECT public.ST_Multi(public.ST_CollectionExtract(public.ST_MakeValid(public.ST_Union(public.ST_MakeValid(
        public.ST_SetSRID(public.ST_GeomFromGeoJSON(version.geojson -> 'geometry'), 4326)))), 3)),
      encode(sha256(convert_to(string_agg(place.slug || ' ' || version.sha256, E'\n' ORDER BY place.slug), 'UTF8')), 'hex')
    INTO outline, made_of
    FROM public.service_areas place
    JOIN public.service_area_geometry_versions version ON version.id = place.current_geometry_id
    WHERE place.market_id = county.id AND (place.slug = ANY (region.places) OR (region.places = ARRAY['*'] AND place.active AND place.type IN ('city', 'neighborhood', 'zip')));
    middle := public.ST_PointOnSurface(outline);
    version_name := 'liber-regions-' || left(made_of, 12);

    INSERT INTO public.service_areas AS area (
      slug, label, type, county, state, center_lat, center_lng, bbox_west, bbox_south, bbox_east, bbox_north, geojson_path, source, source_version,
      source_license, source_url, source_retrieval_url, source_retrieved_at, search_terms, stable_external_id, market_id, active
    ) VALUES (
      region.slug, region.label, 'region', 'Los Angeles County', 'CA', public.ST_Y(middle), public.ST_X(middle),
      public.ST_XMin(public.Box3D(outline)), public.ST_YMin(public.Box3D(outline)), public.ST_XMax(public.Box3D(outline)), public.ST_YMax(public.Box3D(outline)),
      '/api/service-areas/' || region.slug || '/geometry', 'liber-regions', version_name,
      'County of Los Angeles eGIS Terms of Use', source_page, source_page || '/query', '2026-12-24', region.other_names, 'urn:liber:region:' || region.slug, county.id, true
    )
    ON CONFLICT (market_id, slug) DO UPDATE SET
      label = excluded.label, center_lat = excluded.center_lat, center_lng = excluded.center_lng,
      bbox_west = excluded.bbox_west, bbox_south = excluded.bbox_south, bbox_east = excluded.bbox_east, bbox_north = excluded.bbox_north,
      source_version = excluded.source_version, search_terms = excluded.search_terms, active = true, updated_at = now()
    WHERE area.type = 'region'
    RETURNING area.id INTO region_id;
    IF region_id IS NULL THEN
      RAISE EXCEPTION 'Another place already has the address %.', region.slug USING ERRCODE = '23505';
    END IF;

    -- Outlines are kept for good, so a region gets a new one only when its places or their outlines have changed.
    SELECT id INTO version_id FROM public.service_area_geometry_versions WHERE service_area_id = region_id AND dataset_version = version_name;
    IF version_id IS NULL THEN
      feature := jsonb_build_object('type', 'Feature', 'properties', jsonb_build_object('name', region.label), 'geometry', public.ST_AsGeoJSON(outline, 7)::jsonb);
      INSERT INTO public.service_area_geometry_versions (
        service_area_id, dataset_version, geojson, sha256, source_sha256, source, source_version, source_license, source_url, source_retrieval_url, source_retrieved_at
      ) VALUES (
        region_id, version_name, feature, encode(sha256(convert_to(feature::text, 'UTF8')), 'hex'), made_of, 'liber-regions', version_name,
        'County of Los Angeles eGIS Terms of Use', source_page, source_page || '/query', '2026-12-24'
      ) RETURNING id INTO version_id;
    END IF;
    UPDATE public.service_areas area SET current_geometry_id = version.id, geojson_sha256 = version.sha256
    FROM public.service_area_geometry_versions version
    WHERE version.id = version_id AND area.id = region_id AND area.current_geometry_id IS DISTINCT FROM version.id;
    built := built + 1;
  END LOOP;

  UPDATE public.service_areas SET active = false, updated_at = now()
  WHERE market_id = county.id AND type = 'region' AND active AND slug NOT IN (SELECT listed.slug FROM geography_admin.la_county_regions() listed);

  DELETE FROM public.service_area_search_terms WHERE market_id = county.id AND source = 'liber-regions';
  INSERT INTO public.service_area_search_terms (market_id, service_area_id, term_normalized, term_kind, source, reviewed_at)
  SELECT county.id, area.id, other.name COLLATE "C", 'LIBER_REVIEWED_ALIAS', 'liber-regions', '2026-12-24T00:00:00Z'
  FROM (SELECT listed.slug, unnest(listed.other_names) AS name FROM geography_admin.la_county_regions() listed) other
  JOIN public.service_areas area ON area.market_id = county.id AND area.slug = other.slug AND area.active
  ON CONFLICT (market_id, term_normalized, service_area_id) DO NOTHING;

  PERFORM geography_admin.refresh_service_area_shapes();
  PERFORM geography_admin.describe_la_county_places();
  RETURN built;
END;
$$;

REVOKE ALL ON FUNCTION geography_admin.la_county_regions(), geography_admin.la_county_names(), geography_admin.la_county_zip_codes(), geography_admin.la_county_towns(),
  geography_admin.describe_la_county_places(), geography_admin.build_la_county_regions() FROM PUBLIC, anon, authenticated, service_role;

-- A brand-new database has no county yet: scripts/local/stack.mjs builds the regions after it has loaded the places.
DO $areas$
BEGIN
  IF EXISTS (SELECT 1 FROM public.markets WHERE jurisdiction_geoid = '06037' AND active) THEN
    PERFORM geography_admin.build_la_county_regions();
  ELSE
    PERFORM geography_admin.refresh_service_area_shapes();
  END IF;
END;
$areas$;

------------------------------------------------------------------------------------------------------
-- 16. Browsers reach nothing directly: every read and write goes through the server.
------------------------------------------------------------------------------------------------------

DO $rights$
DECLARE
  relation regclass;
BEGIN
  FOR relation IN
    SELECT oid::regclass FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'S') AND relowner = current_user::regrole
  LOOP
    EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, anon, authenticated', relation);
    IF (SELECT relkind IN ('r', 'p') AND NOT relrowsecurity FROM pg_class WHERE oid = relation) THEN
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', relation);
    END IF;
  END LOOP;
END;
$rights$;
-- PostGIS keeps a table and hundreds of functions in "public" that belong to Supabase, who opened them to browsers. We cannot shut
-- those, but the schema around them. Everybody else who came in through PUBLIC, all of them Supabase's own, gets a right by name.
DO $way$
DECLARE
  person name;
BEGIN
  FOR person IN SELECT rolname FROM pg_roles WHERE rolname !~ '^pg_' AND rolname NOT IN ('anon', 'authenticated') LOOP
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', person);
  END LOOP;
END;
$way$;
REVOKE ALL ON SCHEMA public, app_private FROM PUBLIC, anon, authenticated;

COMMIT;
