import Link from "next/link";
import { peopleHref } from "../../lib/admin-people";
import { some } from "../../lib/admin-text";
import { countOf } from "../../lib/format";
import { keepOnlyMe } from "../../server/admin/actions";
import type { LeftFromTesting } from "../../server/admin/test-admins";
import { ConfirmButton } from "../ui/confirm-button";
import { Alert } from "../ui/feedback";
import { PressButton } from "./press-button";

/** Testing mode made everybody an admin. Stands on the desk and on the health page until somebody has decided who stays one. */
export function TestAdmins({ left: { leaving, me, staying } }: { left: LeftFromTesting }) {
  const [one, ...more] = leaving;
  if (!one) return <Alert action={<PressButton action={keepOnlyMe} className="button secondary sm">Stay an admin</PressButton>} tone="bad">You are an admin only because of testing mode.</Alert>;
  const who = more.length
    ? <Link className="link" href={peopleHref({ role: "admin" })}>{me ? countOf(leaving.length, "other") : countOf(leaving.length, "person", "people")}</Link>
    : <Link className="link" href={one.href}>{one.name}</Link>;
  const label = staying.length ? "Remove their role" : "Keep only me";
  return (
    <Alert
      action={(
        <ConfirmButton action={keepOnlyMe} className="button secondary sm" confirm={label} label={label} title={`Take the admin role from ${more.length ? `${leaving.length} people` : one.name}`}>
          <p>{some(leaving.map(({ name }) => name))} can no longer open these pages. Their {more.length ? "accounts" : "account"} and what they have approved stay as they are.</p>
          <p>
            You stay an admin{staying.length ? `, and so ${staying.length === 1 ? "does" : "do"} ${some(staying)}` : ""}.
            To keep somebody else too, open their page first and press &quot;Keep as admin&quot;.
          </p>
        </ConfirmButton>
      )}
      tone="bad"
    >
      {me ? <>You and {who} are admins</> : <>{who} {more.length ? "are admins" : "is an admin"}</>} only because of testing mode.
    </Alert>
  );
}
