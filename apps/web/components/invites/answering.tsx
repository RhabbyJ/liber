"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { TourDialog } from "../messaging/tour-dialog";
import { ReplyDialog } from "./reply-dialog";

type Way = "reply" | "tour";
const Ask = createContext<(way: Way) => void>(() => {});

/**
 * The two dialogs a buyer answers with. They belong to the page and not to the buttons, so that an invite that changes
 * meanwhile takes nobody's words away. `over` says why nobody can answer it any more, `replied` that they did already,
 * maybe on another device while a dialog was open here.
 */
export function Answering({ children, conversationId, name, over, replied }: { children: ReactNode; conversationId: string; name: string; over?: string; replied: boolean }) {
  const router = useRouter();
  const [way, setWay] = useState<Way | null>(null);
  const close = () => setWay(null);
  return (
    <Ask value={setWay}>
      {children}
      <ReplyDialog conversationId={conversationId} name={name} onClose={close} open={way === "reply"} over={over} replied={replied} />
      <TourDialog conversationId={conversationId} onClose={close} onSent={() => router.push(`/messages/${conversationId}`)} open={way === "tour"} over={over} replied={replied} />
    </Ask>
  );
}

export function AnswerButton({ children, className, way }: { children: ReactNode; className: string; way: Way }) {
  const ask = useContext(Ask);
  return <button aria-haspopup="dialog" className={className} onClick={() => ask(way)} type="button">{children}</button>;
}
