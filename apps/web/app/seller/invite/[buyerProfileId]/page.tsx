import { Invite, inviteTitle, type InviteRoute } from "./invite";

export const generateMetadata = (route: InviteRoute) => inviteTitle(route);

export default function InvitePage(route: InviteRoute) { return <Invite {...route} />; }
