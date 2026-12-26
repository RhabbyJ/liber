import { Invite, inviteTitle, type InviteRoute } from "../../../../seller/invite/[buyerProfileId]/invite";

export const generateMetadata = (route: InviteRoute) => inviteTitle(route);

export default function InviteOverPage(route: InviteRoute) { return <Invite {...route} />; }
