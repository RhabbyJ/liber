"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { plansFrom } from "../../lib/plans-link";

export function PlansLink() {
  const search = useSearchParams().toString();
  return <Link className="link alone" href={plansFrom(`${usePathname()}${search ? `?${search}` : ""}`)}>See plans</Link>;
}
