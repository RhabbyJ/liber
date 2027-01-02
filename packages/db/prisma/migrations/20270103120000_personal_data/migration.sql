-- Personal data goes once nobody needs it: papers, IDs at Stripe, and accounts that their owners have closed.
-- Only adds columns and an exception to a rule: the code from before runs on it unchanged.
BEGIN;

ALTER TABLE public."User"
  -- The terms and the privacy policy they said yes to, by the day these are from.
  ADD COLUMN "termsVersion" text,
  ADD COLUMN "termsAcceptedAt" timestamp(3),
  -- Nothing personal is left. The row stays, because chats and letters of others point to it.
  ADD COLUMN "erasedAt" timestamp(3),
  -- The page at Stripe where they can still pay for a plan. Another one is only opened once it is shut.
  ADD COLUMN "planCheckoutId" text,
  ADD CONSTRAINT "User_erased_check" CHECK ("erasedAt" IS NULL OR status = 'SUSPENDED');

-- The file is gone. What was decided on it stays.
ALTER TABLE public."VerificationDocument" ADD COLUMN "fileRemovedAt" timestamp(3);
-- Papers whose file is still there, for the job that looks for those nobody needs.
CREATE INDEX "VerificationDocument_stored_idx" ON public."VerificationDocument" ("reviewStatus", "reviewedAt") WHERE "fileRemovedAt" IS NULL;

-- Stripe has deleted the pictures and the numbers.
ALTER TABLE public."IdentityCheck" ADD COLUMN "redactedAt" timestamp(3);

-- Messages, letters and reports are never deleted while anybody can still need them, and that is as long as one of the two is here.
-- Deletes the deals of somebody whose other side is gone as well, and answers how many. Both accounts have to be erased already.
CREATE FUNCTION app_private.forget_deals(person uuid)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  talks uuid[];
  invites text[];
BEGIN
  SELECT array_agg(talk.id), array_agg(talk."inviteId") INTO talks, invites FROM public."Conversation" talk
  WHERE EXISTS (SELECT 1 FROM public."ConversationParticipant" one WHERE one."conversationId" = talk.id AND one."userId" = person)
    AND NOT EXISTS (
      SELECT 1 FROM public."ConversationParticipant" one JOIN public."User" account ON account.id = one."userId"
      WHERE one."conversationId" = talk.id AND account."erasedAt" IS NULL);
  IF talks IS NULL THEN RETURN 0; END IF;

  PERFORM set_config('liber.forgetting', 'on', true);
  -- In one statement, because a letter and its newest version point to each other.
  WITH letter AS (SELECT id FROM public."LoiNegotiation" WHERE "conversationId" = ANY (talks)),
    a AS (DELETE FROM public."LoiEvent" WHERE "negotiationId" IN (SELECT id FROM letter)),
    b AS (DELETE FROM public."LoiDraft" WHERE "negotiationId" IN (SELECT id FROM letter)),
    c AS (DELETE FROM public."LoiRevision" WHERE "negotiationId" IN (SELECT id FROM letter)),
    d AS (DELETE FROM public."LoiNegotiation" WHERE id IN (SELECT id FROM letter)),
    e AS (DELETE FROM public."Tour" WHERE "conversationId" = ANY (talks)),
    f AS (DELETE FROM public."MessageReport" WHERE "conversationId" = ANY (talks)),
    g AS (DELETE FROM public."Message" WHERE "conversationId" = ANY (talks)),
    h AS (DELETE FROM public."ConversationParticipant" WHERE "conversationId" = ANY (talks)),
    i AS (DELETE FROM public."Conversation" WHERE id = ANY (talks))
  DELETE FROM public."Invite" WHERE id = ANY (invites);
  PERFORM set_config('liber.forgetting', 'off', true);
  RETURN cardinality(talks);
END;
$$;
REVOKE ALL ON FUNCTION app_private.forget_deals(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION app_private.is_forgetting() RETURNS boolean LANGUAGE sql STABLE SET search_path TO ''
AS $$ SELECT coalesce(current_setting('liber.forgetting', true), '') = 'on' $$;
REVOKE ALL ON FUNCTION app_private.is_forgetting() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.preserve_message_evidence()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF app_private.is_forgetting() THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Messages cannot be hard-deleted.' USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(OLD) - 'moderationStatus') IS DISTINCT FROM (to_jsonb(NEW) - 'moderationStatus') THEN
    RAISE EXCEPTION 'Message evidence is immutable.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.preserve_loi_revision()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND app_private.is_forgetting() THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Submitted LOI revisions are immutable.' USING ERRCODE = '55000';
END;
$$;

CREATE OR REPLACE FUNCTION app_private.preserve_loi_event()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND app_private.is_forgetting() THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'LOI events are immutable.' USING ERRCODE = '55000';
END;
$$;

-- The function that keeps what a report is about stays as it is. Only whether one may go is asked before it.
DROP TRIGGER message_report_evidence ON public."MessageReport";
CREATE TRIGGER message_report_evidence BEFORE INSERT OR UPDATE ON public."MessageReport"
  FOR EACH ROW EXECUTE FUNCTION app_private.capture_message_report_evidence();
CREATE TRIGGER message_report_stays BEFORE DELETE ON public."MessageReport"
  FOR EACH ROW WHEN (NOT app_private.is_forgetting()) EXECUTE FUNCTION app_private.capture_message_report_evidence();

COMMIT;
