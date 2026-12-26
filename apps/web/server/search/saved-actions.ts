"use server";

import { prisma } from "@liber/db";
import { changeSearchInput, MOST_SAVED, savedSearchInput, saveSearchInput, searchKey, type Alert } from "@liber/validators";
import { after } from "next/server";
import { areaBySlug } from "../areas/catalogue";
import { seesBuyers, type SessionUser } from "../authz";
import { action } from "../core/action";
import { inTransaction } from "../core/db";
import { conflict, notFound } from "../core/errors";
import { searchOpened, type SavedMark } from "./saved-searches";

const LIMIT = { max: 200, name: "search-save", per: 3_600 };

/** Keeps a search under a name. The same search is never kept twice: it gets the new name and alert. */
export const saveSearch = action({ input: saveSearchInput, limit: LIMIT, name: "search.save" }, async ({ input: { alert, name, query, viewedAt }, user }) => {
  requireBuyers(user);
  const key = searchKey(query);
  if (query.home && !(await prisma.sellerProperty.count({ where: { archivedAt: null, id: query.home, ownerUserId: user.id } }))) throw notFound("This home is no longer in your list.");
  if (query.area && !(await areaBySlug(query.area))) throw notFound("We don't know this place.");
  const now = new Date();
  const seen = viewedAt && viewedAt < now ? viewedAt : now;
  const { isNew, updatedAt, ...mark } = await inTransaction(async (tx) => {
    const where = { userId_query: { query: key, userId: user.id } };
    const before = await tx.savedSearch.findUnique({ select: { alert: true }, where });
    if (!before && await tx.savedSearch.count({ where: { userId: user.id } }) >= MOST_SAVED) {
      throw conflict(`You have ${MOST_SAVED} saved searches. Delete one you no longer need first.`);
    }
    const saved = await tx.savedSearch.upsert({
      create: { alert, checkedAt: now, name, propertyId: query.home, query: key, userId: user.id, viewedAt: seen },
      select: { alert: true, id: true, name: true, updatedAt: true },
      update: { alert, name, ...wokenUp(before?.alert) },
      where,
    });
    return { ...saved, isNew: !before };
  });
  if (isNew) after(() => searchOpened(user.id, key, seen));
  return { data: { ...mark, at: updatedAt.toISOString(), key } satisfies SavedMark };
});

export const changeSearch = action({ input: changeSearchInput, limit: LIMIT, name: "search.change" }, async ({ input: { alert, id, name }, user }) => {
  requireBuyers(user);
  const mine = { id, userId: user.id };
  const before = await prisma.savedSearch.findFirst({ select: { alert: true }, where: mine });
  if (!before) throw notFound("This search was deleted.");
  const at = new Date();
  await prisma.savedSearch.updateMany({ data: { alert, name, updatedAt: at, ...wokenUp(before.alert) }, where: mine });
  return { data: { at: at.toISOString() } };
});

/** Deleting what is gone already is no mistake. */
export const deleteSearch = action({ input: savedSearchInput, limit: LIMIT, name: "search.delete" }, async ({ input: { id }, user }) => {
  await prisma.savedSearch.deleteMany({ where: { id, userId: user.id } });
});

/** Whoever turns an alert on hears about buyers from now on, not about all who came while it was off. */
const wokenUp = (before: Alert | undefined) => (before === "OFF" ? { checkedAt: new Date() } : {});

function requireBuyers(user: SessionUser) {
  if (!seesBuyers(user)) throw notFound();
}
