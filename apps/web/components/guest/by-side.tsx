"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const SELLERS = ["/saved", "/seller"];

/** A page that is not found does not know its own address. This shows `buyers` in the place of a buyer's page and `sellers` in that of a seller's. */
export function BySide({ buyers, children, sellers }: { buyers?: ReactNode; children: ReactNode; sellers?: ReactNode }) {
  const path = usePathname();
  return (path.startsWith("/buyer/") ? buyers : SELLERS.some((page) => path === page || path.startsWith(`${page}/`)) ? sellers : null) ?? children;
}
