"use client";

import type { Chat } from "../messaging/chat";
import { nextSteps } from "../messaging/next-step";
import { useClock } from "../messaging/use-clock";
import { Status } from "../ui/feedback";
import { Ago } from "../ui/time";
import styles from "./chat-news.module.css";

/** What was said last in the chat behind an invite, and what comes next in it. `roomy`: the words may take three lines instead of one. */
export function ChatNews({ chat, roomy = false }: { chat: Chat; roomy?: boolean }) {
  const { now, zone } = useClock();
  const { at, text, you } = chat.last;
  const steps = nextSteps(chat, now, zone);
  return (
    <>
      <span className={styles.last} data-new={chat.unread ? "" : undefined} data-roomy={roomy ? "" : undefined}>
        <span className={styles.words}>{you ? "You: " : ""}{text}</span>
        <Ago at={at} className="meta" />
      </span>
      {steps.length ? (
        <span className={styles.steps}>
          {steps.map(({ kind, text: what, tone }) => <Status key={kind} tone={tone === "info" ? undefined : tone}>{what}</Status>)}
        </span>
      ) : null}
    </>
  );
}
