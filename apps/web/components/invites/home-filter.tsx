"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { listHref } from "../../lib/invite-list";
import type { SentInvites } from "../../server/invites/sent";

/** Which home the list is about. It stands in the address, so a reload and Back keep it. */
export function HomeFilter({ homeId, homes, part, path }: Pick<SentInvites, "homeId" | "homes" | "part"> & { path: string }) {
  const router = useRouter();
  const [loading, load] = useTransition();
  const [shown, show] = useOptimistic(homeId ?? "");
  return (
    <select
      aria-label="Home"
      className="input"
      data-loading={loading ? "" : undefined}
      onChange={({ target: { value } }) => load(() => { show(value); router.replace(listHref(path, { homeId: value, show: part }), { scroll: false }); })}
      value={shown}
    >
      <option value="">All homes</option>
      {homes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
  );
}
