"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { Tabs } from "../ui/tabs";

/**
 * They stay on the screen while the list below changes. The address alone would be wrong while a buyer is open over the
 * page. `selling`: only the visits of sellers are kept, so nobody else has a list of them.
 */
export function SavedTabs({ selling }: { selling: boolean }) {
  const segment = useSelectedLayoutSegment();
  return (
    <Tabs
      current={segment ? `/saved/${segment}` : "/saved"}
      items={[
        { href: "/saved", label: "Buyers" },
        { href: "/saved/searches", label: "Searches" },
        ...(selling ? [{ href: "/saved/viewed", label: "Viewed" }] : []),
        { href: "/saved/hidden", label: "Hidden" },
      ]}
      label="Saved"
    />
  );
}
