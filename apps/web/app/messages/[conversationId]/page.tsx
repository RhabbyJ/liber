import { uuid } from "@liber/validators";
import type { Brought } from "../../../components/messaging/chat";
import { Pane } from "../../../components/messaging/pane";
import type { SessionUser } from "../../../server/authz";
import { AppError } from "../../../server/core/errors";
import { reportError } from "../../../server/core/report";
import { threadOf } from "../../../server/messaging/thread";
import { requireUser } from "../../../server/session";

export default async function ConversationPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId: id } = await params;
  const user = await requireUser(`/messages/${encodeURIComponent(id)}`);
  return <Pane first={read(user, id)} firstId={id} />;
}

/** The browser shows it as soon as it is there. It tries again by itself when this could not be read. */
async function read(user: SessionUser, id: string): Promise<Brought> {
  if (!uuid.safeParse(id).success) return null;
  try {
    return await threadOf(user, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") return null;
    await reportError("messages.thread", error);
  }
}
