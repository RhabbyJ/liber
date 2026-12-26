"use client";

import { REPORT_REASONS } from "@liber/validators";
import { reportMessage } from "../../server/messaging/actions";
import { Report } from "../people/report";

/** Tells the admins about one message, or about the words of an invite. */
export function ReportDialog({ conversationId, messageId, onDone, text, title = "Report this message", ...rest }: {
  /** The reader has blocked this person already. */
  blocked: boolean;
  conversationId: string;
  messageId: string;
  name: string;
  onClose: () => void;
  onDone?: () => void;
  open: boolean;
  text: string;
  title?: string;
}) {
  return (
    <Report
      {...rest} action={reportMessage} fields={{ conversationId, messageId }} onDone={() => onDone?.()} question="What is wrong with it?" quote={text}
      reads="We read it and the messages around it." reasons={REPORT_REASONS} title={title}
    />
  );
}
