import type { ComponentProps } from "react";
import { Empty } from "../ui/feedback";
import { ComposeBar } from "./compose-bar";

/** What there is to say instead of the form. No <Page>: its footer runs on the server only, and the error page needs this too. */
export function ComposeNotice(what: Omit<ComponentProps<typeof Empty>, "heading">) {
  return (
    <div className="page wide">
      <ComposeBar />
      <Empty {...what} heading="h1" />
    </div>
  );
}
