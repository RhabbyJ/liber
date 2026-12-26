import { INVITE_HOURS } from "@liber/validators";
import Link from "next/link";
import { buyersHref } from "../../lib/property-steps";
import { isApprovedSeller, type SessionUser } from "../../server/authz";
import { homeStatuses } from "../../server/homes/status";
import { Empty } from "../ui/feedback";

/** Nothing sent yet: the next step on the way to a first invite. */
export async function NoneSent({ seller }: { seller: SessionUser }) {
  const homes = [...await homeStatuses(seller.id)].filter(([, { kind }]) => kind !== "ARCHIVED");
  const ready = homes.find(([, { kind }]) => kind === "READY")?.[0];
  const [text, action, href] = !homes.length ? ["Add your home first. Then you can find buyers who fit it and invite them.", "Add your home", "/seller/properties/new"]
    : !ready ? ["You can invite buyers as soon as one of your homes is ready.", "Open your homes", "/seller/properties"]
      : !isApprovedSeller(seller) ? ["You can invite buyers as soon as your account is approved.", "Open your homes", "/seller/properties"]
        : [`Find a buyer who fits your home and invite them. They have ${INVITE_HOURS} hours to reply.`, "Find buyers", buyersHref(ready)];
  return <Empty actions={<Link className="button" href={href}>{action}</Link>} icon="mail" title="No invites yet">{text}</Empty>;
}
