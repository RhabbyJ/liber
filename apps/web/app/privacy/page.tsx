import type { Metadata } from "next";
import Link from "next/link";
import { Legal } from "../../components/legal/legal";
import { Words } from "../../components/ui/words";
import { date } from "../../lib/format";
import { TERMS_VERSION } from "../../lib/terms";
import { COMES_BACK_DAYS } from "../../server/account/door";
import { writeToUs } from "../../server/account/support";
import { checkPrice } from "../../server/identity/price";
import { KEPT_DAYS } from "../../server/verification/old-papers";

export const metadata: Metadata = { alternates: { canonical: "/privacy" }, description: "What LiberDoor knows about you, who sees it and what you can do about it.", title: "Privacy policy" };

/** What is written here is what the site does: change both together, and docs/sections/personal-data.md. When it matters to people, TERMS_VERSION asks them again. */
export default function PrivacyPage() {
  const write = writeToUs();
  const paid = checkPrice() !== null;
  return (
    <Legal
      date={date(`${TERMS_VERSION}T12:00:00Z`)}
      intro="LiberDoor is private by design. This is what we know about you, who sees it, how long we keep it, and what you can do about it."
      parts={[
        {
          title: "What we know about you", text: (
            <>
              <p>You give us most of it yourself:</p>
              <ul>
                <li>Your name, email address and whether you buy, sell or both. Your password is only kept scrambled, so nobody can read it.</li>
                <li>As a buyer: the places, budget, way of paying and wishes in your profile, and your note.</li>
                <li>As a seller: the address, facts, price and photos of your homes.</li>
                <li>The papers you send us to be checked, and what was decided about them.</li>
                <li>Your invites, chats, tours and letters of intent, with the names, phone numbers and email addresses you write into them.</li>
                <li>The searches and buyers you save, your private notes, whom you block and what you report.</li>
                {paid ? <li>What you paid for and when. We never see your card number.</li> : null}
              </ul>
              <p>We get some of it another way:</p>
              <ul>
                <li>When you were last here, and the internet address and kind of browser you log in with. We use them to protect accounts.</li>
                <li>Facts about a home and the name of its owner, from public property records.</li>
                {paid ? <li>The result of your ID check, the name on your ID and, while a home is being verified, the address on it. We compare that address and don&apos;t keep it.</li> : null}
              </ul>
            </>
          ),
        },
        {
          title: "What we use it for", text: <p>To run LiberDoor: to show buyers to sellers, to bring invites, chats and letters to the right person, to check homes and papers, to send you the emails you want, to take payments, and to keep out fraud. For nothing else.</p>,
        },
        {
          title: "Who sees what", text: (
            <ul>
              <li><strong>Other people</strong> see your first name, the first letter of your last name, and your badges. They never see your papers, and only see your email address or phone number if you write it to them.</li>
              <li><strong>Sellers we approved</strong> see a buyer&apos;s whole profile: places, exact budget, way of paying, wishes, note, and the day they were last here.</li>
              <li><strong>Guests</strong> see a few buyers with a rounded budget, and can&apos;t reach them.</li>
              <li><strong>The buyers you invite</strong> see your home with its address. Nobody else does, except our team.</li>
              <li><strong>The other side of a letter of intent</strong> sees the full name, email address and phone number in it.</li>
              <li><strong>Our team</strong> can see accounts, profiles, homes, papers and payments, and reads a chat when somebody in it reports it. Each time one of us opens a paper, that is written down.</li>
            </ul>
          ),
        },
        ...(paid ? [{
          id: "id-check", title: "Your ID check", text: (
            <>
              <p>Stripe checks IDs for us. It takes pictures of your ID and a selfie, and measures both faces to see whether they are the same person. Stripe asks for your consent before that.</p>
              <ul>
                <li>The pictures stay at Stripe. The few of us who manage our Stripe account could open them there. We don&apos;t copy them.</li>
                <li>Stripe says that it deletes the measurements of your face within one year, and keeps the rest for up to seven years.</li>
                <li>We ask Stripe to delete what it keeps for us when your check runs out after a year, and when your account is deleted. An ID check that you never finish is deleted after about 90 days.</li>
                <li>Stripe also keeps some of it for itself, against fraud. For that, write to <a className="link" href="mailto:privacy@stripe.com">privacy@stripe.com</a>. More is in <a className="link" href="https://support.stripe.com/questions/managing-your-id-verification-information" rel="noreferrer" target="_blank">Stripe&apos;s answers</a> and its <a className="link" href="https://stripe.com/privacy" rel="noreferrer" target="_blank">privacy policy</a>.</li>
                {write ? <li>You don&apos;t have to take a selfie. We can look at your ID with you another way.<Words text={write} /></li> : null}
              </ul>
            </>
          ),
        }] : []),
        {
          title: "Who helps us run it", text: (
            <>
              <p>These companies handle data for us:</p>
              <ul>
                <li>Supabase stores accounts, data and files. Vercel runs the website.</li>
                {paid ? <li>Stripe takes payments, keeps your card and email address for a monthly plan, and checks IDs.</li> : null}
                <li>Mapbox draws the map and finds addresses. Melissa looks up an address in public property records. Both get the address, and not who you are.</li>
                <li>Resend sends our emails.</li>
                {process.env.SENTRY_DSN?.trim() ? <li>Sentry tells us about errors on the site, without names or email addresses.</li> : null}
              </ul>
              <p>We don&apos;t sell your data or share it for advertising. We hand something over when the law requires it, or to protect somebody from harm. If LiberDoor is ever sold, your data goes along under the same promises, and we tell you before.</p>
            </>
          ),
        },
        {
          title: "Cookies and your browser", text: (
            <>
              <p>We use cookies to keep you logged in, for up to 60 days after your last visit, and to recognize a browser that has logged in before, for a year. Your browser also keeps unsent messages, drafts and your last search, so that nothing gets lost.</p>
              <p>There are no cookies for advertising, and nobody follows you from here to other sites. So nothing changes when your browser sends a &quot;Do Not Track&quot; signal.</p>
            </>
          ),
        },
        {
          title: "How long we keep it", text: (
            <ul>
              <li>Your account, profile, homes and chats: as long as you have an account.</li>
              <li>Papers: as long as they count, for a badge or a verified home, and at most {KEPT_DAYS} days longer.</li>
              <li>After you close your account, we keep everything for {COMES_BACK_DAYS} days in case you want it back. Then we delete it for good. It can take a little longer while a report about you is open or a plan is still running, and until it is gone from our backups.</li>
              <li>What you wrote to others, and the letters you sent them, stay in their chats without your name until they have left, too.</li>
              <li>What was paid, and what our team decided, stays as a record, without your name.</li>
              <li>If we suspend an account, we keep what we need so that the person can&apos;t simply come back.</li>
            </ul>
          ),
        },
        {
          title: "What you can do", text: (
            <>
              <p>Under <Link className="link" href="/account#help">Account</Link> you can change what we know about you, download it, choose which emails you get, and close your account. You can also ask us to show, correct or delete something. That costs nothing, and nobody is treated worse for asking.<Words text={write} /></p>
              <p>We answer within 45 days, and may ask you to prove that the account is yours.</p>
            </>
          ),
        },
        { title: "How we protect it", text: <p>Everything is encrypted on its way and where it is stored. Papers are private, and we keep a picture of each page instead of the file you sent. Nobody can promise perfect safety. If somebody gets at your data who shouldn&apos;t, we tell you as the law requires.</p> },
        { title: "Children", text: <p>LiberDoor is for people who are 18 or older. We don&apos;t knowingly keep data about anybody younger.</p> },
        { title: "When this changes", text: <p>The date on top says since when this applies. When something changes that matters to you, we show it to you on LiberDoor and ask you to read it.</p> },
      ]}
      title="Privacy policy"
    />
  );
}
