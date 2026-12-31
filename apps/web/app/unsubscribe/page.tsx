import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton } from "../../components/ui/form";
import { Page } from "../../components/ui/page";
import { TOPICS } from "../../lib/notification-topics";
import { reach } from "../../server/core/outage";
import { saveLinkedPreference } from "../../server/notify/actions";
import { linkedPreference } from "../../server/notify/unsubscribe";

export const metadata: Metadata = { robots: { follow: false, index: false }, title: "Email settings" };

const SETTINGS = "/account#notifications";

/** Where "Unsubscribe" in a mail leads. Opening it changes nothing, because mail filters open every link; the button does. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  const link = await reach(linkedPreference(t));
  if (!link) {
    return (
      <Page description="You can choose your emails in your account." title="This link no longer works" width="narrow">
        <div className="cluster"><Link className="button" href={SETTINGS}>Open settings</Link></div>
      </Page>
    );
  }

  const { about } = TOPICS[link.topic];
  return (
    <div aria-live="polite">
      <Page
        description={link.on ? "You see everything on LiberDoor, with or without them." : `No more emails about ${about}. You still see everything on LiberDoor.`}
        title={link.on ? `You get emails about ${about}` : "You're unsubscribed"}
        width="narrow"
      >
        <ActionForm action={saveLinkedPreference} className="cluster" fields={{ on: String(!link.on), t: String(t) }}>
          <SubmitButton className={link.on ? "button" : "button secondary"}>{link.on ? "Unsubscribe" : "Subscribe again"}</SubmitButton>
          <Link className="button ghost" href={SETTINGS}>Email settings</Link>
        </ActionForm>
      </Page>
    </div>
  );
}
