"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { BuyerInviteResponseState } from "../lib/buyer-invite-response";
import type { InviteView } from "../lib/invite-status";
import { Icon } from "./icon";

/** A received invite's replies: tour, LOI, question, open chat, decline, and block. */
export function BuyerInviteResponses({ invite, actionId, action }: {
  invite: InviteView;
  actionId: string;
  action: (state: BuyerInviteResponseState, formData: FormData) => Promise<BuyerInviteResponseState>;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: false, message: "" });
  const [questionOpen, setQuestionOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [questionActionId, setQuestionActionId] = useState(actionId);
  const awaitingReply = invite.status === "Sent" || invite.status === "Viewed";
  const active = awaitingReply || invite.status === "Accepted";
  const canChat = active && invite.conversationAvailable && Boolean(invite.conversationId);
  const questionId = `invite-question-${invite.id}`;

  return (
    <>
      {state.message ? (
        <p className={`buyer-invite-alert ${state.ok ? "success" : "error"}`} role={state.ok ? "status" : "alert"}>
          <Icon name={state.ok ? "check" : "info"} size={18} />
          <span>{state.message}</span>
        </p>
      ) : null}

      {canChat ? (
        <>
          <div className="buyer-invite-actions">
            {invite.status === "Accepted" ? <Link className="button primary" href={`/messages/${invite.conversationId}`}><Icon name="message" size={16} />Open chat</Link> : null}
            <form action={formAction} className="buyer-invite-responses" aria-busy={pending}>
              <input name="inviteId" type="hidden" value={invite.id} />
              <input name="clientActionId" type="hidden" value={actionId} />
              <button className={`button ${awaitingReply ? "primary" : "secondary"}`} disabled={pending} name="intent" type="submit" value="TOUR"><Icon name="calendar" size={16} />Request a tour</button>
              <button className="button secondary" disabled={pending} name="intent" type="submit" value="LOI"><Icon name="doc" size={16} />Start LOI</button>
              <button aria-controls={questionId} aria-expanded={questionOpen} className="link-button buyer-invite-ask" disabled={pending} onClick={() => setQuestionOpen(!questionOpen)} type="button">
                <Icon name="message" size={16} />Ask a question<Icon className="buyer-invite-ask-chevron" name="chevron-down" size={16} />
              </button>
            </form>
          </div>
          {questionOpen ? (
            <form action={formAction} className="buyer-invite-question" aria-busy={pending}>
              <input name="inviteId" type="hidden" value={invite.id} />
              <input name="clientActionId" type="hidden" value={questionActionId} />
              <input name="intent" type="hidden" value="QUESTION" />
              <label htmlFor={questionId}>What would you like to know?</label>
              <textarea aria-describedby={`${questionId}-hint`} disabled={pending} id={questionId} maxLength={500} name="question" onChange={(event) => { setQuestion(event.target.value); setQuestionActionId(crypto.randomUUID()); }} placeholder="Ask about the property, timing, or a viewing…" required rows={3} value={question} />
              <div className="buyer-invite-question-footer"><p id={`${questionId}-hint`}>Keep personal, financial, and sensitive information out of chat.</p><span>{question.length}/500</span></div>
              <button className="button primary" disabled={pending || !question.trim()} type="submit">{pending ? "Sending…" : "Send question"}</button>
            </form>
          ) : null}
        </>
      ) : active ? <p className="buyer-invite-unavailable">Chat is unavailable for this invite right now. Refresh to try again; your question won’t be sent until chat is available.</p> : null}

      <form action={formAction} className="buyer-invite-footer" aria-busy={pending}>
        <input name="inviteId" type="hidden" value={invite.id} />
        <input name="clientActionId" type="hidden" value={actionId} />
        {awaitingReply ? <button className="buyer-invite-text-button" disabled={pending} name="intent" type="submit" value="DECLINED">Not a fit? Decline</button> : <span className="buyer-invite-closed-note">{invite.status === "Accepted" ? "Continue privately with the seller." : "This invite is closed."}</span>}
        {invite.conversationId ? (
          <details className="buyer-invite-more">
            <summary>More<Icon name="chevron-down" size={14} /></summary>
            <div className="buyer-invite-more-menu">
              <button className="buyer-invite-text-button danger" disabled={pending} name="intent" type="submit" value="BLOCK">Block seller</button>
            </div>
          </details>
        ) : null}
      </form>
    </>
  );
}
