import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminTabs } from "../../../../components/admin/admin-tabs";
import { FilterChoice, FilterForm, FilterSearch } from "../../../../components/admin/filter-form";
import { Avatar } from "../../../../components/ui/avatar";
import { Empty, Status } from "../../../../components/ui/feedback";
import { Page } from "../../../../components/ui/page";
import { Ago } from "../../../../components/ui/time";
import { PEOPLE_PER_PAGE, PEOPLE_ROLES, PEOPLE_STATES, peopleHref, peopleQuery } from "../../../../lib/admin-people";
import { countOf, date, number } from "../../../../lib/format";
import { people } from "../../../../server/admin/people";
import { requireSessionRole } from "../../../../server/session";
import styles from "./people.module.css";

export const metadata: Metadata = { title: "People" };

/** Everybody with an account, newest first. */
export default async function PeoplePage({ searchParams }: PageProps<"/admin/people">) {
  const query = peopleQuery(await searchParams);
  await requireSessionRole("ADMIN", peopleHref(query));
  const { rows, total } = await people(query);
  const last = Math.max(1, Math.ceil(total / PEOPLE_PER_PAGE));
  if (query.page > last) redirect(peopleHref({ ...query, page: last }));
  const first = (query.page - 1) * PEOPLE_PER_PAGE + 1;

  return (
    <Page tabs={<AdminTabs current="people" />} title="Admin" width="wide">
      <FilterForm path="/admin/people">
        <FilterSearch label="Name, email, code or address" name="q" value={query.q} />
        <FilterChoice every="All roles" label="Role" name="role" options={PEOPLE_ROLES} value={query.role} />
        <FilterChoice every="Any state" label="State" name="state" options={PEOPLE_STATES} value={query.state} />
      </FilterForm>
      {rows.length ? (
        <section aria-labelledby="found" className="stack">
          <h2 aria-live="polite" className={styles.count} id="found">{countOf(total, "person", "people")}</h2>
          <ul className="rows">
            {rows.map(({ email, joinedAt, lastActiveAt, person, roles, state }) => (
              <li className={`row ${styles.person}`} key={person.id}>
                <Avatar person={person} size={40} />
                <div className="row-text">
                  <strong><Link className="row-link" href={person.href}>{person.name}</Link></strong>
                  {email === person.name ? null : <span className="meta">{email}</span>}
                </div>
                <span className={styles.roles}>{roles}</span>
                <span className={styles.state}>{state ? <Status tone={state.tone}>{state.label}</Status> : null}</span>
                <span className={`meta ${styles.dates}`}><span className={styles.joined}>Joined {date(joinedAt)}</span><span>{lastActiveAt ? <>Here <Ago at={lastActiveAt} sentence /></> : "Never here"}</span></span>
              </li>
            ))}
          </ul>
          {last > 1 ? (
            <nav aria-label="Pages" className={styles.pages}>
              {query.page > 1 ? <Link className="button secondary" href={peopleHref({ ...query, page: query.page - 1 })}>Previous</Link> : <span />}
              <span className="meta">{number(first)} to {number(first + rows.length - 1)} of {number(total)}</span>
              {query.page < last ? <Link className="button secondary" href={peopleHref({ ...query, page: query.page + 1 })}>Next</Link> : <span />}
            </nav>
          ) : null}
        </section>
      ) : (
        <Empty actions={<Link className="button secondary" href="/admin/people">Show everybody</Link>} icon="people" title="Nobody found" />
      )}
    </Page>
  );
}
