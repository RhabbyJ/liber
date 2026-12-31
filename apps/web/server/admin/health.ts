import { countOf } from "../../lib/format";
import { jobHealth, jobTroubles } from "../jobs/health";
import { mailHealth, type Trouble } from "../notify/health";
import { hasStripe, isLive } from "../payments/stripe";
import { filesAnswer } from "../uploads/storage";

/** One thing that people notice at once when it breaks. `text` says how it is while there are no troubles. */
type Check = { name: string; text: string; troubles: Trouble[] };

/** The jobs that ask Stripe. When one fails it is about payments, and is not said a second time. */
const ASK_STRIPE = ["ID checks", "Plans"];

/** Whether LiberDoor works, in sentences for whoever runs it and not only for whoever wrote it. The jobs and the mail stand beside it for the details. */
export async function checkup() {
  const [files, jobs, mail] = await Promise.all([filesAnswer(), jobHealth(), mailHealth()]);
  const noStripe = jobs.filter(({ name, state }) => state === "FAILED" && ASK_STRIPE.includes(name));
  const checks: Check[] = [
    {
      name: "Emails", troubles: mail.troubles,
      text: mail.pretending ? "On this computer emails are only pretended." : `They go out. ${mail.sentToday ? `${countOf(mail.sentToday, "email")} so far today.` : "None yet today."}`,
    },
    {
      name: "Payments",
      text: !hasStripe() ? "They are off, so nobody is asked for an ID check and there are no plans." : isLive() ? "People can pay for plans and ID checks." : "Only test cards work, so no money comes in.",
      troubles: noStripe.length ? [{ text: "We can't tell how payments stand. People may not be able to pay.", todo: "Look at status.stripe.com. The details below have Stripe's answer." }] : [],
    },
    {
      name: "Deadlines and reminders", text: "They run by themselves.",
      troubles: jobTroubles(jobs.filter((job) => !noStripe.includes(job))).map((trouble) => ({ todo: "It is tried again by itself. The details below say what went wrong.", ...trouble })),
    },
    {
      name: "Photos and papers", text: "People can send and open them.",
      troubles: files ? [] : [{ text: "Nobody can send or open photos and papers right now.", todo: "Look at status.supabase.com. If all is well there, open the project on supabase.com, then Storage." }],
    },
  ];
  return { checks, jobs, mail };
}
