import { prisma } from "@liber/db";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SettingGroup, Setting } from "../../components/account/setting";
import { AddSide } from "../../components/account/add-side";
import { ChangeEmail } from "../../components/account/email-setting";
import { ChangeName } from "../../components/account/name-setting";
import { ChangePassword } from "../../components/account/password-setting";
import { CloseAccount } from "../../components/account/close-account";
import { ColorSetting } from "../../components/account/color-setting";
import { RoleForm } from "../../components/account/role-form";
import styles from "../../components/account/account.module.css";
import { AuthFrame } from "../../components/auth/auth-frame";
import { AuthPage } from "../../components/auth/auth-page";
import { AtAnchor } from "../../components/guest/at-anchor";
import { checkText } from "../../components/identity/words";
import { LiveRefresh } from "../../components/invites/live-refresh";
import { NotificationPreferences } from "../../components/notifications/preferences";
import { UnblockButton } from "../../components/people/unblock-button";
import { SellerAccessNote } from "../../components/seller-access-note";
import { Avatar } from "../../components/ui/avatar";
import { ActionForm, SubmitButton } from "../../components/ui/form";
import { Page } from "../../components/ui/page";
import { Words } from "../../components/ui/words";
import { date } from "../../lib/format";
import { newAddressOf } from "../../server/account/addresses";
import { whatCloses } from "../../server/account/closing";
import { mailPauseLeft } from "../../server/account/limits";
import { isNameChecked, isOpenElsewhere } from "../../server/account/me";
import { secondStepFor } from "../../server/account/second-step";
import { logOutOthers } from "../../server/account/settings";
import { hasRole, missingSide } from "../../server/authz";
import { supportEmail, writeToUs } from "../../server/account/support";
import { blockedPeople } from "../../server/blocks/blocks";
import { checkAhead, lastCheckStatus } from "../../server/identity/check";
import { checkedId } from "../../server/identity/checked";
import { checkPrice } from "../../server/identity/price";
import { emailPreferences } from "../../server/notify/preferences";
import { publicPerson } from "../../server/people";
import { planOf, planText } from "../../server/plans/plans";
import { requireUser } from "../../server/session";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser("/account");
  if (user.adminStep && !user.roles.length) redirect(secondStepFor("/account"));
  if (!user.roles.length) return <AuthFrame><AuthPage title="One more thing"><RoleForm name={user.name ?? ""} /></AuthPage></AuthFrame>;

  const [buys, sells, missing] = [hasRole(user, "BUYER"), hasRole(user, "SELLER"), missingSide(user)];
  const [blocked, change, isElsewhere, isFixed, preferences, idChecked, idStatus, plan, ends, check] = await Promise.all([
    blockedPeople(user.id), newAddressOf(user.id), isOpenElsewhere(user.id), isNameChecked(user.id), emailPreferences(user.id), checkedId(prisma, user.id), checkPrice() ? lastCheckStatus(user.id) : undefined,
    checkPrice() && sells ? planOf(prisma, user.id) : null, whatCloses(user), missing && checkAhead(user.id),
  ]);
  const seen = publicPerson(user);
  const support = supportEmail();
  const idCheck = checkText(idStatus, idChecked && date(idChecked.at));
  return (
    <Page title="Account">
      <LiveRefresh asOf={new Date().toISOString()} />
      <div className="stack loose">
        <SellerAccessNote quiet user={user} />

        <SettingGroup id="you" title="About you">
          <ul className="rows">
            <Setting action={isFixed ? null : <ChangeName name={user.name ?? ""} />} label="Name">
              <span className={styles.value}>{user.name}</span>
              <span className="meta">Others see {seen.name}</span>
              {isFixed ? <span className="meta">It&apos;s on your ID or on papers you sent us.<Words text={writeToUs() ? `${writeToUs().replace(/\.$/, "")} if it has changed.` : ""} /></span> : null}
            </Setting>
            {buys || sells ? (
              <Setting action={missing && <AddSide className="button secondary sm" costs={check?.price ? `The ID check costs ${check.price}, once for buying and selling.` : ""} side={missing} />} label="Your account is for">
                <span className={styles.value}>{missing === "SELLER" ? "Buying" : missing === "BUYER" ? "Selling" : "Buying and selling"}</span>
              </Setting>
            ) : null}
            {checkPrice() ? (
              <Setting action={<Link className={`link ${styles.change}`} href="/account/identity">{idCheck.action}<span className="visually-hidden"> your ID check</span></Link>} label="ID check">
                <span className={idChecked ? styles.value : "soft"}>{idCheck.text}</span>
              </Setting>
            ) : null}
            {plan ? (
              <Setting action={<Link className={`link ${styles.change}`} href="/pricing">See plans</Link>} label="Plan">
                <span className={styles.value}>{planText(plan)}</span>
              </Setting>
            ) : null}
            {/* Somebody else can log in while the page stands here. */}
            <Setting action={<ColorSetting color={seen.color} key={user.id} name={user.name ?? ""} />} label="Color" />
          </ul>
        </SettingGroup>

        <SettingGroup id="login" title="Login">
          <ul className="rows">
            <Setting
              action={<ChangeEmail change={change && { ...change, secondsLeft: mailPauseLeft(change.sent) }} email={user.email} support={support} />}
              label="Email"
            >
              <span className={styles.value}>{user.email}</span>
              {change ? <span className="meta">Changes to {change.email} once you enter the codes we sent.</span> : null}
            </Setting>
            <Setting action={<ChangePassword email={user.email} />} label="Password" />
            {isElsewhere ? (
              <Setting
                action={<ActionForm action={logOutOthers}><SubmitButton className="button secondary sm">Log out there</SubmitButton></ActionForm>}
                label="Other devices"
              >
                <span className="soft">You&apos;re logged in somewhere else, too.</span>
              </Setting>
            ) : null}
          </ul>
        </SettingGroup>

        <SettingGroup id="notifications" title="Emails"><NotificationPreferences key={user.id} preferences={preferences} roles={user.roles} /></SettingGroup>

        {blocked.length ? (
          <SettingGroup id="blocked" title="Blocked people">
            <ul className="rows">
              {blocked.map(({ person, since }) => (
                <li className="row" key={person.code}>
                  <Avatar person={person} />
                  <div className="row-text"><div><strong>{person.name}</strong> <span className="fine">{person.code}</span></div><span className="meta">Since {date(since)}</span></div>
                  <UnblockButton code={person.code} name={person.name} />
                </li>
              ))}
            </ul>
          </SettingGroup>
        ) : null}

        <SettingGroup id="help" title="Help">
          <ul className="rows">
            <Setting action={<Link className={`link ${styles.change}`} href="/how-it-works">Open<span className="visually-hidden"> How it works</span></Link>} label="How it works" />
            {support ? (
              <Setting action={<a className={`link ${styles.change}`} href={`mailto:${support}`}>Write to us</a>} label="Questions or problems">
                <span className={`soft ${styles.value}`}>{support}</span>
              </Setting>
            ) : null}
            {/* No <Link>: it would fetch the file before anybody asks for it. */}
            <Setting action={<a className={`link ${styles.change}`} download href="/account/data">Download<span className="visually-hidden"> your data</span></a>} label="Your data">
              <span className="soft">Everything we keep about you, as one file.</span>
            </Setting>
            <Setting action={<CloseAccount ends={ends} support={support} />} label="Close account"><span className="soft">Nobody can find you here anymore.</span></Setting>
          </ul>
        </SettingGroup>
      </div>
      <AtAnchor />
    </Page>
  );
}
