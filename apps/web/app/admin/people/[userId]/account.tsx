import { SUSPENSIONS } from "@liber/validators";
import Link from "next/link";
import { DecideButton } from "../../../../components/admin/decide-button";
import { reasonsFrom } from "../../../../components/admin/reasons";
import { ConfirmButton } from "../../../../components/ui/confirm-button";
import { Field, Input } from "../../../../components/ui/form";
import { Ago } from "../../../../components/ui/time";
import { suspendText } from "../../../../lib/admin-text";
import { date } from "../../../../lib/format";
import { firstName } from "../../../../lib/person";
import { changeName, makeAdmin, removeAdmin, suspendPerson } from "../../../../server/admin/actions";
import { rolesText } from "../../../../server/admin/people";
import type { PersonPage } from "../../../../server/admin/person";
import { testingMode } from "../../../../server/testing-mode";

/** The account itself: its name, its roles, what was paid, and the way to shut it. `me` is the admin who looks at it. */
export function AccountPart({ found, me }: { found: PersonPage; me: string }) {
  const { admin, adminFromTesting, idCheck, joinedAt, lastActiveAt, lostMail, mine, name: ownName, person, roles, seller, suspended, unfinished } = found;
  const [name, fields] = [firstName(person), { userId: person.id }];
  const isMe = person.id === me;
  return (
    <>
      <h2>Account</h2>
      <dl>
        <div><dt>Roles</dt><dd>{rolesText(roles)}</dd></div>
        <div><dt>Joined</dt><dd>{date(joinedAt)}</dd></div>
        <div><dt>Last here</dt><dd>{lastActiveAt ? <Ago at={lastActiveAt} /> : "Not yet"}</dd></div>
        {seller?.plan ? <div><dt>Plan</dt><dd>{seller.plan}</dd></div> : null}
        {idCheck ? <div><dt>ID check</dt><dd>{idCheck.text}</dd></div> : null}
        {idCheck?.payment ? <div><dt>Paid for it</dt><dd><a className="link" href={idCheck.payment.href} rel="noreferrer" target="_blank">{idCheck.payment.text}</a></dd></div> : null}
      </dl>
      {idCheck?.more ? <p className="meta">{idCheck.more}</p> : null}
      {lostMail ? (
        <p className="meta">
          An email could not be sent, <Ago at={lostMail.at} sentence />: “{lostMail.subject}”. {lostMail.reason} <Link className="link" href="/admin/health">Health</Link>
        </p>
      ) : null}
      {adminFromTesting ? <p className="meta">{isMe ? "You are" : `${name} is`} an admin only because of testing mode.</p> : null}
      {isMe ? <p className="meta">This is you. Another admin can change your role.</p> : null}
      <div className="cluster">
        {mine ? null : (
          <ConfirmButton action={changeName} className="button secondary sm" confirm="Change" danger={false} fields={{ ...fields, seen: ownName }} label="Change name" title={`Change the name of ${person.name}`}>
            <Field hint={`${name} is told. Others see the first name and the last initial.`} label="Full name" name="name"><Input autoComplete="off" data-focus="" defaultValue={ownName} spellCheck={false} /></Field>
          </ConfirmButton>
        )}
        {isMe || suspended || (admin && !adminFromTesting) ? null : (
          <ConfirmButton
            action={makeAdmin}
            className="button secondary sm"
            confirm={admin ? "Keep as admin" : "Make admin"}
            danger={false}
            fields={fields}
            label={admin ? "Keep as admin" : "Make admin"}
            title={admin ? `Keep ${person.name} as an admin` : `Make ${person.name} an admin`}
          >
            <p>Admins see everybody&apos;s private documents and decide about homes, people and reports.{admin ? "" : ` ${name} is told.`}</p>
          </ConfirmButton>
        )}
        {isMe || !admin || testingMode() ? null : (
          <ConfirmButton action={removeAdmin} className="button secondary sm" confirm="Remove" fields={fields} label="Remove admin role" title={`Remove ${person.name} as an admin`}>
            <p>{name} can no longer open these pages. What {name} has decided stays as it is.</p>
          </ConfirmButton>
        )}
        {isMe || suspended ? null : (
          <DecideButton action={suspendPerson} className="button secondary sm" confirm="Suspend" fields={fields} label="Suspend account" reader={`${name} reads this when logging in.`} reasons={reasonsFrom(SUSPENSIONS)} title={`Suspend ${person.name}`}>
            {suspendText(name, unfinished)}
          </DecideButton>
        )}
      </div>
    </>
  );
}
