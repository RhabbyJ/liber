import { SettingGroup } from "../../components/account/setting";
import { Skeleton } from "../../components/ui/feedback";

/** With the ids of the page, so a link to one of them finds it at once. */
const GROUPS = [["you", "About you", 180], ["login", "Login", 242], ["notifications", "Emails", 450]] as const;

export default function Loading() {
  return (
    <div aria-busy="true" className="page" role="status">
      <span className="visually-hidden">Loading</span>
      <header className="page-head"><h1>Account</h1></header>
      <div className="stack loose">
        {GROUPS.map(([id, title, height]) => <SettingGroup id={id} key={id} title={title}><Skeleton card height={height} /></SettingGroup>)}
      </div>
    </div>
  );
}
