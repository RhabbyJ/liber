-- People pay once for a check of their photo ID, which Stripe does: buyers before their first profile goes online, sellers before
-- their first invite. Whoever decides about a home also sees whom the county has as its owner.
-- Only adds a type, a table and two empty columns: the code from before runs on it unchanged.
BEGIN;

CREATE TYPE public."IdentityCheckStatus" AS ENUM ('UNPAID', 'PAID', 'PROCESSING', 'FAILED', 'OTHER_NAME', 'VERIFIED', 'REFUNDED');

CREATE TABLE public."IdentityCheck" (
  id text PRIMARY KEY,
  "userId" uuid NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  status public."IdentityCheckStatus" NOT NULL DEFAULT 'UNPAID',
  "amountCents" integer NOT NULL,
  "checkoutSessionId" text,
  "paymentIntentId" text,
  "verificationSessionId" text,
  problem text,
  "nameOnId" text,
  next text,
  "paidAt" timestamp(3),
  "verifiedAt" timestamp(3),
  "expiresAt" timestamp(3),
  "badgeGivenAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL,
  CONSTRAINT "IdentityCheck_amount_check" CHECK ("amountCents" > 0),
  -- Nobody is checked without having paid, or verified without a day until which it counts.
  CONSTRAINT "IdentityCheck_paid_check" CHECK (status = 'UNPAID' OR "paidAt" IS NOT NULL),
  CONSTRAINT "IdentityCheck_verified_check" CHECK (status NOT IN ('OTHER_NAME', 'VERIFIED') OR ("verifiedAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "nameOnId" IS NOT NULL))
);
CREATE UNIQUE INDEX "IdentityCheck_checkoutSessionId_key" ON public."IdentityCheck" ("checkoutSessionId");
CREATE UNIQUE INDEX "IdentityCheck_paymentIntentId_key" ON public."IdentityCheck" ("paymentIntentId");
CREATE UNIQUE INDEX "IdentityCheck_verificationSessionId_key" ON public."IdentityCheck" ("verificationSessionId");
CREATE INDEX "IdentityCheck_userId_idx" ON public."IdentityCheck" ("userId");
-- One at a time: nobody pays twice for the same thing.
CREATE UNIQUE INDEX "IdentityCheck_open_key" ON public."IdentityCheck" ("userId") WHERE status NOT IN ('VERIFIED', 'REFUNDED');

REVOKE ALL ON public."IdentityCheck" FROM PUBLIC, anon, authenticated;
ALTER TABLE public."IdentityCheck" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."SellerProperty"
  ADD COLUMN "recordOwner" text,
  ADD COLUMN "recordOwnerVersion" integer;

COMMIT;
