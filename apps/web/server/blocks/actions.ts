"use server";

import { prisma } from "@liber/db";
import { rowId, uuid } from "@liber/validators";
import { refresh } from "next/cache";
import { z } from "zod";
import { action } from "../core/action";
import { inTransaction } from "../core/db";
import { notFound } from "../core/errors";
import { blockPerson, unblockPerson } from "../deals/deals";
import { personSelect, publicPerson } from "../people";
import { personBehind } from "./blocks";

const target = z.union([z.object({ conversationId: uuid }), z.object({ inviteId: rowId }), z.object({ buyerProfileId: rowId })]);

/** Ends everything between two people and keeps them apart. The other one is never told. <BlockButton> says why it does not refresh. */
export const block = action({ input: target, limit: { max: 60, name: "block", per: 3600 }, name: "block" }, async ({ input, user }) => {
  const { id, name } = await personBehind(user, input);
  await inTransaction((tx) => blockPerson(tx, { blockedId: id, blockerId: user.id }));
  return { message: `${name} is blocked.` };
});

/** `code` is the code beside a blocked person's name, because pages never hold account ids. */
export const unblock = action({ input: z.object({ code: z.string().max(40) }), limit: { max: 60, name: "block", per: 3600 }, name: "unblock" }, async ({ input, user }) => {
  const blocks = await prisma.userBlock.findMany({ select: { blocked: { select: personSelect } }, where: { blockerUserId: user.id } });
  const person = blocks.map(({ blocked }) => blocked).find((blocked) => publicPerson(blocked).code === input.code);
  if (!person) throw notFound();
  await inTransaction((tx) => unblockPerson(tx, { blockedId: person.id, blockerId: user.id }));
  refresh();
  return { message: `${publicPerson(person).name} is no longer blocked.` };
});
