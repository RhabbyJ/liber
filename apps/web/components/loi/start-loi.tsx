"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { startLoi } from "../../server/loi/actions";
import { call } from "../ui/call";
import { useSending } from "../ui/sending";
import { toast, toastRefusal } from "../ui/toast";

/** Starts the buyer's letter of intent for this conversation, or opens the one that is there. */
export function StartLoi({ children = "Write a letter of intent", className = "button secondary", conversationId }: { children?: ReactNode; className?: string; conversationId: string }) {
  const router = useRouter();
  const [pending, send] = useSending();
  return (
    <button
      aria-disabled={pending || undefined}
      className={className}
      data-busy={pending ? "" : undefined}
      onClick={() => {
        if (pending) return;
        send(async (isHere) => {
          const result = await call(startLoi, { conversationId });
          if (!result.ok) { toastRefusal(result); return; }
          const href = result.next!;
          if (!isHere()) { toast("Your LOI is ready", { href, label: "Open" }); return; }
          return () => router.push(href);
        });
      }}
      role={className.includes("menu-item") ? "menuitem" : undefined}
      type="button"
    >
      {children}
    </button>
  );
}
