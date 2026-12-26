import type { Metadata } from "next";
import Link from "next/link";
import { AdminTabs } from "../../../components/admin/admin-tabs";
import { FilterChoice, FilterForm, FilterSearch } from "../../../components/admin/filter-form";
import { HistoryList } from "../../../components/admin/history-list";
import { Empty } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { HISTORY_KINDS, historyHref, historyQuery } from "../../../lib/admin-history";
import { dayKey, dayName } from "../../../lib/format";
import { history } from "../../../server/admin/history";
import { requireSessionRole } from "../../../server/session";
import styles from "./history.module.css";

export const metadata: Metadata = { title: "History" };

/** Who decided what, newest first, one sentence each. A record to read: nothing is undone from here. */
export default async function HistoryPage({ searchParams }: PageProps<"/admin/history">) {
  const query = historyQuery(await searchParams);
  const me = await requireSessionRole("ADMIN", historyHref(query));
  const { entries, next, nobody, person } = await history(query, me.id);
  const days = [...new Set(entries.map(({ at }) => dayKey(at)))].map((key) => ({ key, list: entries.filter(({ at }) => dayKey(at) === key) }));

  return (
    <Page tabs={<AdminTabs current="history" />} title="Admin" width="wide">
      <FilterForm path="/admin/history">
        <FilterSearch label="Name, email, code or address" means={person === query.person ? undefined : query.person} name="person" value={person} />
        <FilterChoice every="All decisions" label="Kind" name="kind" options={HISTORY_KINDS} value={query.kind} />
      </FilterForm>
      {entries.length ? (
        <div className="stack loose">
          {days.map(({ key, list }) => (
            <section key={key}>
              <h2 className={styles.day}>{dayName(list[0]!.at)}</h2>
              <HistoryList card entries={list} />
            </section>
          ))}
          {next || query.before ? (
            <nav aria-label="Pages" className="cluster">
              {query.before ? <Link className="button secondary" href={historyHref({ ...query, before: "" })}>Newest</Link> : null}
              {next ? <Link className="button secondary" href={historyHref({ ...query, before: next })}>Older</Link> : null}
            </nav>
          ) : null}
        </div>
      ) : (
        <Empty actions={query.person || query.kind || query.before ? <Link className="button secondary" href="/admin/history">Show everything</Link> : null} icon={nobody ? "people" : "clock"} title={nobody ? "Nobody found" : "Nothing here yet"} />
      )}
    </Page>
  );
}
