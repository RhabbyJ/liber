-- What becomes of terms both have agreed on. One of the two says it, the other one can correct it, and LiberDoor does not check it.
-- Only adds columns and words: the code from before runs on it unchanged.
BEGIN;

ALTER TABLE public."LoiNegotiation"
  -- There is a contract, prepared somewhere else. It stays when the sale closes or falls through afterwards.
  ADD COLUMN "contractAt" timestamp(3),
  ADD COLUMN "saleClosedAt" timestamp(3),
  ADD COLUMN "fellThroughAt" timestamp(3),
  -- Who of the two said the last of it.
  ADD COLUMN "outcomeByUserId" uuid,
  ADD CONSTRAINT "LoiNegotiation_outcome_check" CHECK (
    (coalesce("contractAt", "saleClosedAt", "fellThroughAt") IS NULL OR (status = 'TERMS_ALIGNED' AND "outcomeByUserId" IS NOT NULL))
    AND ("saleClosedAt" IS NULL OR "fellThroughAt" IS NULL)
    AND ("outcomeByUserId" IS NULL OR "outcomeByUserId" IN ("buyerUserId", "sellerUserId")));

ALTER TYPE public."MessageEvent" ADD VALUE 'LOI_CONTRACT';
ALTER TYPE public."MessageEvent" ADD VALUE 'LOI_SALE_CLOSED';
ALTER TYPE public."MessageEvent" ADD VALUE 'LOI_FELL_THROUGH';
ALTER TYPE public."MessageEvent" ADD VALUE 'LOI_CORRECTED_OUTCOME';
ALTER TYPE public."MessageEvent" ADD VALUE 'LOI_SELLER_NAMED';

COMMIT;
