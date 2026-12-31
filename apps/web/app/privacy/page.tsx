import type { Metadata } from "next";
import Link from "next/link";
import { Legal } from "../../components/legal/legal";
import { Words } from "../../components/ui/words";
import { writeToUs } from "../../server/account/support";
import { checkPrice } from "../../server/identity/price";

export const metadata: Metadata = { alternates: { canonical: "/privacy" }, description: "What LiberDoor knows about you, who sees it and what you can do about it.", title: "Privacy" };

/** What is written here is what the site does. Change both together: docs/product/production-decisions.md. */
export default function PrivacyPage() {
  const write = writeToUs();
  const paid = checkPrice() !== null;
  return (
    <Legal
      date="December 31, 2026"
      intro="LiberDoor is private by design. This is what we know about you, who sees it, and what you can do about it."
      parts={[
        {
          title: "What we keep", text: (
            <ul>
              <li>Your name, email address and the kind of account you have.</li>
              <li>As a buyer: the places, budget and wishes in your profile.</li>
              <li>As a seller: the address, facts, price and photos of your homes, and whom county records name as the owner.</li>
              <li>The papers you send us to be checked, and what was decided about them.</li>
              <li>Your invites, chats, tours and letters of intent, and the searches and buyers you save.</li>
              <li>When you were last here and, to protect accounts, a scrambled form of the internet address you log in from.</li>
              {paid ? <li>What you paid for and when. We never see your card number.</li> : null}
            </ul>
          ),
        },
        {
          title: "Who sees what", text: (
            <ul>
              <li>Other people see your first name, the first letter of your last name, and your badges. Never your full name, email address or papers.</li>
              <li>Guests see a few buyers with rounded budgets and no way to reach them.</li>
              <li>Only the buyers you invite see your home and its address.</li>
              <li>Our team sees what a decision needs: a home, a paper, a report. It is written down when somebody of us opens a paper.</li>
            </ul>
          ),
        },
        {
          title: "Who helps us run it", text: (
            <>
              <p>These companies handle data for us, and only for this:</p>
              <ul>
                <li>Supabase stores accounts, data and files. Vercel runs the website.</li>
                {paid ? <li>Stripe takes payments, keeps your card and email address for a monthly plan, and checks IDs. It keeps the picture of your ID and your selfie. We get the name, whether the check passed, and, while a home is being verified, the address on the ID, which we compare and don&apos;t keep.</li> : null}
                <li>Mapbox draws the map and finds addresses. Melissa looks up an address in public property records.</li>
                <li>Resend sends our emails.</li>
              </ul>
              <p>We don&apos;t sell your data, share it for advertising, or put advertising trackers on this site. We hand something over when the law requires it.</p>
            </>
          ),
        },
        { title: "Cookies", text: <p>We use cookies only to keep you logged in and to remember how you left the map or a form. There are none for advertising.</p> },
        { title: "How long we keep it", text: <p>As long as you have an account. When you close it, nobody finds or sees you here anymore. Some records stay when somebody else needs them, such as a chat you were part of, or when the law asks for them.</p> },
        {
          title: "What you can do", text: (
            <p>You can see and change most of this yourself under <Link className="link" href="/account">Account</Link>, and close your account there. You can ask us what we have about you, to correct it, or to delete it. California law gives you these rights, and using them never costs you anything here.<Words text={write} /></p>
          ),
        },
        { title: "Children", text: <p>LiberDoor is for adults. We don&apos;t knowingly keep data about anybody under 18.</p> },
      ]}
      title="Privacy"
    />
  );
}
