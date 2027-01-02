import { SUSPENSIONS } from "@liber/validators";
import Link from "next/link";
import { Fragment } from "react";
import { DecideButton } from "../../../../components/admin/decide-button";
import { reasonsFrom } from "../../../../components/admin/reasons";
import { ConfirmButton } from "../../../../components/ui/confirm-button";
import { Field, Input } from "../../../../components/ui/form";
import { Ago } from "../../../../components/ui/time";
import { suspendText } from "../../../../lib/admin-text";
import { date } from "../../../../lib/format";
import { firstName } from "../../../../lib/person";
import { changeName, deletePerson, makeAdmin, markIdChecked, removeAdmin, resetLoginCode, suspendPerson } from "../../../../server/admin/actions";
import { CLOSED } from "../../../../server/account/door";
import { rolesText } from "../../../../server/admin/people";
import type { PersonPage } from "../../../../server/admin/person";
import { testingMode } from "../../../../server/testing-mode";

/** The account itself: its name, its roles, what was paid, and the way to shut it. `me` is the admin who looks at it. */
export function AccountPart({ found, me }: { found: PersonPage; me: string }) {
  const { admin, adminFromTesting, idCheck, isDeleted, joinedAt, lastActiveAt, lostMail, mine, name: ownName, person, roles, seller, suspended, twins, unfinished } = found;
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
      {twins.length ? (
        <p className="meta">
          {twins.length === 1 ? "Another account has" : "Other accounts have"} the same name:{" "}
          {twins.map(({ email, href, shut }, index) => <Fragment key={href}>{index ? ", " : ""}<Link className="link" href={href}>{email}</Link>{shut ? " (suspended or refused)" : ""}</Fragment>)}
        </p>
      ) : null}
      {lostMail ? (
        <p className="meta">
          An email could not be sent, <Ago at={lostMail.at} sentence />: “{lostMail.subject}”. {lostMail.reason} <Link className="link" href="/admin/health">Health</Link>
        </p>
      ) : null}
      {adminFromTesting ? <p className="meta">{isMe ? "You are" : `${name} is`} an admin only because of testing mode.</p> : null}
      {isMe ? <p className="meta">This is you. Another admin can change your role.</p> : null}
      <div className="cluster">
        {mine || isDeleted ? null : (
          <ConfirmButton action={changeName} className="button secondary sm" confirm="Change" danger={false} fields={{ ...fields, seen: ownName }} label="Change name" title={`Change the name of ${person.name}`}>
            <Field hint={`${name} is told. Others see the first name and the last initial.`} label="Full name" name="name"><Input autoComplete="off" data-focus="" defaultValue={ownName} spellCheck={false} /></Field>
          </ConfirmButton>
        )}
        {isMe || suspended || isDeleted || !idCheck || idCheck.isDone || !roles.some((role) => role !== "ADMIN") ? null : (
          <ConfirmButton action={markIdChecked} className="button secondary sm" confirm="Mark as verified" danger={false} fields={fields} label="Verify ID yourself" title={`Verify the ID of ${person.name}`}>
            <p>For somebody who doesn&apos;t want to take a selfie for Stripe. Look at the ID and the face together, in person or on a video call. Don&apos;t ask for a picture of the ID.</p>
            <Field hint={`The account says ${ownName || "nothing"}.`} label="Name on the ID" name="name"><Input autoComplete="off" data-focus="" spellCheck={false} /></Field>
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
        {isMe || !admin || !found.hasLoginCode ? null : (
          <ConfirmButton action={resetLoginCode} className="button secondary sm" confirm="Reset" fields={fields} label="Reset login code" title={`Reset the login code of ${person.name}?`}>
            <p>Only when {name} has lost the phone. Call first: somebody else could be asking.</p>
            <p>{name} is logged out everywhere and sets up a new code with the next login.</p>
          </ConfirmButton>
        )}
        {isMe || !admin || testingMode() ? null : (
          <ConfirmButton action={removeAdmin} className="button secondary sm" confirm="Remove" fields={fields} label="Remove admin role" title={`Remove ${person.name} as an admin`}>
            <p>{name} can no longer open these pages. What {name} has decided stays as it is.</p>
          </ConfirmButton>
        )}
        {suspended && !isDeleted ? (
          <ConfirmButton action={deletePerson} className="button secondary sm" confirm="Delete for good" fields={{ ...fields, seen: found.seen }} label="Delete for good" title={`Delete the account of ${person.name}?`}>
            <p>Their profile, homes, photos and papers are deleted here, and their ID at Stripe. Nobody can bring them back.</p>
            <p>Others keep the chats and letters they had with {name}.{suspended.reason === CLOSED ? "" : ` And ${name} can sign up again like anybody else.`}</p>
          </ConfirmButton>
        ) : null}
        {isMe || suspended ? null : (
          <DecideButton action={suspendPerson} className="button secondary sm" confirm="Suspend" fields={fields} label="Suspend account" reader={`${name} reads this when logging in.`} reasons={reasonsFrom(SUSPENSIONS)} title={`Suspend ${person.name}`}>
            {suspendText(name, unfinished)}
          </DecideButton>
        )}
      </div>
    </>
  );
}
