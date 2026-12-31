"use client";

import { hasSomething, MESSAGE_MAX, QUICK_REPLIES } from "@liber/validators";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { refreshLive } from "../../lib/live";
import { request, RequestError } from "../messaging/request";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { Alert } from "../ui/feedback";
import { Field, LeaveButton, Textarea } from "../ui/form";
import { useSending } from "../ui/sending";
import { toast, toastRefusal } from "../ui/toast";
import { useDraft } from "./draft";

/** `id` makes sending the same words twice harmless: after a lost connection nobody knows whether they arrived. */
type Draft = { id: string; text: string };
const NOTHING: Draft = { id: "", text: "" };
type Props = { conversationId: string; name: string; onClose: () => void; over?: string; replied: boolean };
const isQuick = (text: string) => QUICK_REPLIES.some((reply) => reply.text === text.trim());
/** On a phone a focused box brings up the keyboard, which covers the replies to pick from and the button. */
const hasMouse = () => window.matchMedia("(pointer: fine)").matches;

/**
 * The buyer's first words. Sending them accepts the invite and opens the chat. `over` says why nobody can answer any
 * more. When that happens while somebody writes, their words stay on the screen, and only "Send" goes.
 */
export function ReplyDialog({ open, ...props }: Props & { open: boolean }) {
  const kept = useDraft<Draft>(`reply:${props.conversationId}`, NOTHING);
  return open ? <OpenReplyDialog {...props} kept={kept} /> : null;
}

/** Gone when it is closed, so whoever has left before the answer came hears in a message how it went. */
function OpenReplyDialog({ conversationId, kept: { draft, forget, write: keep }, name, onClose, over, replied }: Props & { kept: ReturnType<typeof useDraft<Draft>> }) {
  const router = useRouter();
  const [problem, setProblem] = useState("");
  const [busy, startSending] = useSending();
  const box = useRef<HTMLTextAreaElement>(null);

  function write(text: string) {
    setProblem("");
    keep({ id: crypto.randomUUID(), text });
  }

  function quick(text: string) {
    // Whatever somebody wrote themselves stays.
    write(hasSomething(draft.text) && !isQuick(draft.text) ? `${draft.text.trimEnd()}\n\n${text}` : text);
    if (hasMouse()) box.current?.focus();
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (busy || over) return;
    if (!hasSomething(draft.text)) {
      setProblem("Write a reply, or pick one.");
      box.current?.focus();
      return;
    }
    const chat = `/messages/${conversationId}`;
    startSending(async (isHere) => {
      try {
        await request(`/api/conversations/${conversationId}/messages`, { body: { body: draft.text, clientMessageId: draft.id } });
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        if (isHere()) setProblem(error.message);
        else toastRefusal(error);
        // The invite ended in the meantime: the page behind says how.
        if (error.code === "DEAL_CLOSED") router.refresh();
        return;
      }
      forget();
      refreshLive();
      if (isHere()) return () => router.push(chat);
      // Whoever has gone somewhere else in the meantime stays there, maybe on the list that has this invite in it.
      toast("Reply sent", { href: chat, label: "Open chat" });
      router.refresh();
    });
  }

  const isBlank = !hasSomething(draft.text);
  const empty = !over && problem && isBlank;
  const refusal = over ?? (empty ? "" : problem);
  const hint = replied ? `You replied already. This goes to your chat with ${name}.` : `Sending accepts the invite and opens a chat with ${name}.`;
  return (
    <Dialog locked={busy} onClose={onClose} open title={`Reply to ${name}`}>
      <form noValidate onSubmit={send}>
        <DialogBody>
          {refusal ? <Alert live tone={over ? "info" : "bad"}>{refusal}</Alert> : null}
          {over ? null : (
            <div aria-label="Quick replies" className="chips" role="group">
              {QUICK_REPLIES.map(({ label, text, value }) => <button aria-pressed={draft.text.trim() === text} className="chip" key={value} onClick={() => quick(text)} type="button">{label}</button>)}
            </div>
          )}
          {over && isBlank ? null : (
            <Field error={empty ? problem : undefined} hideLabel hint={over ? undefined : hint} label="Your reply" name="reply">
              <Textarea
                data-focus={hasMouse() ? "" : undefined}
                max={MESSAGE_MAX}
                onChange={(event) => write(event.currentTarget.value)}
                placeholder="Write your own, or pick one above"
                readOnly={Boolean(over)}
                ref={box}
                rows={4}
                value={draft.text}
              />
            </Field>
          )}
        </DialogBody>
        <DialogFoot>
          <LeaveButton busy={busy} onClick={onClose}>{over ? "Close" : "Cancel"}</LeaveButton>
          {over ? null : <button aria-disabled={busy || undefined} className="button" data-busy={busy ? "" : undefined} type="submit">Send</button>}
        </DialogFoot>
      </form>
    </Dialog>
  );
}
