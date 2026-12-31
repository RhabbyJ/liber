-- Sellers can pay once for more homes and invites for some months. And a home is verified without anybody looking when the
-- seller's checked ID names the owner that the county has on file: such a decision has no reviewer and no papers.
-- Papers are kept as pictures the server has made of them, so nobody ever opens the file a stranger sent.
-- Only adds and takes conditions away: the code from before runs on it unchanged, until the first home is verified that way.
BEGIN;

CREATE TYPE public."SellerPlan" AS ENUM ('PLUS', 'PRO');

CREATE TABLE public."SellerPass" (
  id text PRIMARY KEY,
  "userId" uuid NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  plan public."SellerPlan" NOT NULL,
  "isLive" boolean NOT NULL,
  "amountCents" integer NOT NULL,
  "checkoutSessionId" text NOT NULL,
  "paymentIntentId" text,
  "startsAt" timestamp(3) NOT NULL,
  "endsAt" timestamp(3) NOT NULL,
  "refundedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellerPass_amount_check" CHECK ("amountCents" >= 0),
  CONSTRAINT "SellerPass_time_check" CHECK ("endsAt" > "startsAt")
);
-- One payment is one pass, however often we hear of it.
CREATE UNIQUE INDEX "SellerPass_checkoutSessionId_key" ON public."SellerPass" ("checkoutSessionId");
CREATE UNIQUE INDEX "SellerPass_paymentIntentId_key" ON public."SellerPass" ("paymentIntentId");
CREATE INDEX "SellerPass_userId_endsAt_idx" ON public."SellerPass" ("userId", "endsAt");

REVOKE ALL ON public."SellerPass" FROM PUBLIC, anon, authenticated;
ALTER TABLE public."SellerPass" ENABLE ROW LEVEL SECURITY;

-- A check can cost nothing: with a pass it is included, and there can be codes for a whole price.
ALTER TABLE public."IdentityCheck" DROP CONSTRAINT "IdentityCheck_amount_check";
ALTER TABLE public."IdentityCheck" ADD CONSTRAINT "IdentityCheck_amount_check" CHECK ("amountCents" >= 0);

-- What was paid and shown with Stripe's test keys stops counting the moment the real ones are set. So far there were only those.
ALTER TABLE public."IdentityCheck" ADD COLUMN "isLive" boolean NOT NULL DEFAULT false;
DROP INDEX public."IdentityCheck_open_key";
CREATE UNIQUE INDEX "IdentityCheck_open_key" ON public."IdentityCheck" ("userId", "isLive") WHERE status NOT IN ('VERIFIED', 'REFUNDED');

-- Whether the stored file was made by the server. The files from before were sent by the team while it tested.
ALTER TABLE public."VerificationDocument" ADD COLUMN "isRendered" boolean NOT NULL DEFAULT false;

ALTER TABLE public."PropertyVerificationDecision"
  ALTER COLUMN "reviewerUserId" DROP NOT NULL,
  ALTER COLUMN "governmentIdDocumentId" DROP NOT NULL,
  ALTER COLUMN "addressEvidenceDocumentId" DROP NOT NULL,
  -- Only a yes can come without a person.
  ADD CONSTRAINT "PropertyVerificationDecision_reviewer_check" CHECK ("reviewerUserId" IS NOT NULL OR decision = 'APPROVED');

COMMIT;
