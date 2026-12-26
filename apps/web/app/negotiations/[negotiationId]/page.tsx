import { uuid } from "@liber/validators";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { LetterPage } from "../../../components/loi/letter-page";
import { AppError } from "../../../server/core/errors";
import { readExchange } from "../../../server/loi/read";
import { requireUser } from "../../../server/session";

type Route = { params: Promise<{ negotiationId: string }>; searchParams: Promise<{ version?: string | string[] }> };

/** Read once for the title and the page. Every letter of an exchange leads to the whole exchange. */
const read = cache(async (letterId: string, version: number) => {
  const user = await requireUser(`/negotiations/${encodeURIComponent(letterId)}`);
  if (!uuid.safeParse(letterId).success) notFound();
  return readExchange(user.id, letterId, version).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
});
const asked = async ({ params, searchParams }: Route) => read((await params).negotiationId, Number((await searchParams).version));

export async function generateMetadata(route: Route): Promise<Metadata> {
  return { title: `LOI for ${(await asked(route)).home.name}` };
}

export default async function Negotiation(route: Route) {
  const letter = await asked(route);
  const { buyerProfile } = await requireUser(`/negotiations/${letter.letterId}`);
  // Nobody can switch a draft on, or a profile the team has hidden.
  const findable = !buyerProfile || buyerProfile.hidden || buyerProfile.status === "DRAFT" ? null : buyerProfile.status === "ACTIVE";
  return <LetterPage findable={findable} letter={letter} />;
}
