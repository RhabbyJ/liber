import { INVITE_HOURS } from "@liber/validators";
import type { Metadata } from "next";
import Link from "next/link";
import { Legal } from "../../components/legal/legal";
import { Words } from "../../components/ui/words";
import { date } from "../../lib/format";
import { TERMS_VERSION } from "../../lib/terms";
import { writeToUs } from "../../server/account/support";
import { checkPrice } from "../../server/identity/price";

export const metadata: Metadata = { alternates: { canonical: "/terms" }, description: "The rules for using LiberDoor.", title: "Terms of use" };

/** What is written here is what the site does: change both together. When it matters to people, TERMS_VERSION asks them again. */
export default function TermsPage() {
  const price = checkPrice();
  const write = writeToUs();
  return (
    <Legal
      date={date(`${TERMS_VERSION}T12:00:00Z`)}
      intro="These are the rules for using LiberDoor. By creating an account you agree to them, and to our privacy policy."
      parts={[
        { title: "What LiberDoor is", text: <p>A private directory of people who want to buy a home in Los Angeles County. Sellers search it and invite buyers to a home. We bring people together. We are not a real estate broker, agent, lender, escrow or law firm, we don&apos;t represent either side, and we don&apos;t advise on prices or contracts.</p> },
        { title: "Who can use it", text: <p>Adults who are 18 or older and use their own name. One person has one account. You keep your password to yourself and answer for what happens with your account. What we know about you and who sees it is in our <Link className="link" href="/privacy">privacy policy</Link>.</p> },
        {
          title: "What you promise", text: (
            <ul>
              <li>What you say about yourself, your budget and your home is true.</li>
              <li>You only add a home that you own or may sell for its owner.</li>
              <li>You only send papers that are yours.</li>
              <li>You treat everybody fairly and follow the fair housing laws. Nobody is chosen, turned down or treated differently because of race, color, ancestry, national origin, citizenship, immigration status, language, religion, sex, gender, sexual orientation, marital status, children, age, disability, military service, source of income or anything else the law protects.</li>
              <li>You don&apos;t copy the directory, send advertising, or use what you learn here for anything but buying or selling a home.</li>
            </ul>
          ),
        },
        { title: "What our checks mean", text: <p>A badge or &quot;verified&quot; says what was checked and when: a photo ID, a pre-approval, proof of funds, or who owns a home. It isn&apos;t a promise that somebody will buy, can pay or is honest, and it says nothing about who may get a home. Look at the home, the papers and the person yourself before you decide.</p> },
        { title: "Invites, tours and letters", text: <p>An invite is not an offer. A buyer has {INVITE_HOURS} hours to answer it, and either side can stop at any time. Terms you agree on here are a starting point for a contract that is prepared elsewhere. They bind nobody. No money for a home goes through LiberDoor. Never send a deposit to somebody because of a message here.</p> },
        ...(price ? [{
          title: "Payments", text: (
            <>
              <p>The ID check costs {price}, once. Others see that you passed it for a year. After that you can renew it if you like, for what it costs then. Plans for sellers cost what the <Link className="link" href="/pricing">pricing page</Link> says and are charged to your card every month until you cancel. You can cancel there at any time, online and without writing to us, and the plan then ends with the month you paid for. We tell you before a price changes for you, and remind you once a year that the plan is running.</p>
              <p>Stripe takes the payment. If something you paid for didn&apos;t work because of us, we refund it.<Words text={write} /></p>
            </>
          ),
        }] : []),
        { title: "Chats and reports", text: <p>Chats are kept on LiberDoor so that both sides can read them. When somebody reports a message, our team reads that chat to decide about it. By using the chat you agree to that.</p> },
        { title: "What we can do", text: <p>We may hide a profile, take a home offline, or suspend an account when somebody breaks these rules, puts others at risk or a check turns out to be wrong. We tell the person why, unless the law or somebody&apos;s safety forbids it. We may change or stop parts of LiberDoor.</p> },
        { title: "What is yours", text: <p>Your words, photos and papers stay yours. You allow us to store them, and to show your words and photos to the people you use LiberDoor with, only to run LiberDoor. Your papers are only for our team.</p> },
        { title: "Where our responsibility ends", text: <p>LiberDoor is provided as it is. As far as the law allows, we are not responsible for what users say or do, for a sale that fails, or for losses that follow from them. Nothing here takes away rights that the law gives you.</p> },
        { title: "Leaving, and changes to these terms", text: <p>You can close your account at any time under <Link className="link" href="/account#help">Account</Link>. When these terms change in a way that matters to you, we show you the new ones and ask you to agree. The law of California applies.<Words text={write ? ` Questions?${write}` : ""} /></p> },
      ]}
      title="Terms of use"
    />
  );
}
