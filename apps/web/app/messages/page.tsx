import { Pane } from "../../components/messaging/pane";
import { requireUser } from "../../server/session";

export default async function MessagesPage() {
  await requireUser("/messages");
  return <Pane />;
}
