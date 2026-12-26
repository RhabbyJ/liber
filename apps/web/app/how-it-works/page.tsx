import type { Metadata } from "next";
import { getSessionUser } from "../../server/session";
import { Guide } from "./guide";

export const metadata: Metadata = {
  alternates: { canonical: "/how-it-works" },
  description: "Buyers in Los Angeles County say what home they want. Owners see them on a map and invite the right ones, without a public listing.",
  title: "How it works",
};

export default async function HowItWorksPage() { return <Guide user={await getSessionUser().catch(() => null)} />; }
