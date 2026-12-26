import type { ReactNode } from "react";
import { SavedTabs } from "../../../components/saved/saved-tabs";
import { Page } from "../../../components/ui/page";
import { isApprovedSeller } from "../../../server/authz";
import { savedViewer } from "../viewer";

/** The heading and the tabs stay while the list under them changes. Every page checks for itself who may see it. */
export default async function SavedLayout({ children }: { children: ReactNode }) {
  const { allowed, user } = await savedViewer("/saved");
  return <Page tabs={allowed ? <SavedTabs selling={isApprovedSeller(user)} /> : null} title="Saved" width="wide">{children}</Page>;
}
