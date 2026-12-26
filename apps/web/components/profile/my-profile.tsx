import { INVITE_HOURS, MAX_AREAS } from "@liber/validators";
import Link from "next/link";
import type { ReactNode } from "react";
import { COUNTY } from "../../lib/areas";
import type { BuyerAnswers, ChosenArea, ProfilePart } from "../../lib/buyer-profile";
import { countOf } from "../../lib/format";
import type { OwnProfile } from "../../server/buyer/profile";
import { BuyerView } from "../buyer/buyer-view";
import { AskBeforeLeaving, LiveWhenSaved } from "../homes/unsaved";
import { Icon } from "../icon";
import { Alert } from "../ui/feedback";
import { Page } from "../ui/page";
import { GET_VERIFIED, type verificationNews } from "../verification/words";
import { EditPart } from "./edit-part";
import { FindableSwitch, Happening, PublishAgain } from "./findable";
import styles from "./my-profile.module.css";
import { CardPreview } from "./preview";

/** Which part to open for a problem with a field, and what the button says. */
const REPAIRS: Record<string, { label: string; part: ProfilePart }> = {
  areas: { label: "Choose places", part: "areas" },
  bio: { label: "Edit the text", part: "about" },
  budgetMax: { label: "Set your budget", part: "money" },
  homeTypes: { label: "Choose home types", part: "home" },
};

type Verified = ReturnType<typeof verificationNews>;
/** So long nobody has to wonder yet why no seller has looked. */
const QUIET_MS = 14 * 86_400_000;

/** The buyer's own profile: whether it can be found, what is happening, and the page as sellers see it, each part with Edit. */
export function MyProfile({ news, places, profile, verified }: { news: { invites: number; views: { total: number; week: number } }; places: ChosenArea[]; profile: OwnProfile; verified: Verified }) {
  const { answers, facts, hidden, problems, publishedAt, status } = profile;
  const edit = (part: ProfilePart) => <EditPart answers={answers} part={part} places={places} />;
  const repair = (field: string) => <EditPart answers={answers} className="button secondary sm" label={REPAIRS[field]?.label ?? "Edit"} part={REPAIRS[field]?.part ?? "money"} places={places} />;
  const online = status === "ACTIVE" && !hidden;
  const now = new Date();
  const isQuiet = online && !problems.areas && !news.views.total && publishedAt !== null && now.getTime() - Date.parse(publishedAt) > QUIET_MS;
  return (
    <Page title="Your profile" width="wide">
      <AskBeforeLeaving>
        {hidden ? <Hidden changed={hidden.changed} reason={hidden.reason} /> : null}
        <div className={styles.columns}>
          <Happening now={[status, ...Object.keys(problems)].join(" ")}>
            {hidden ? null : status === "DRAFT" ? <Offline problems={problems}>{repair}</Offline> : <FindableSwitch on={status === "ACTIVE"} />}
            {/* One of the places was closed, and the others go on. */}
            {status !== "DRAFT" && problems.areas ? <div className={styles.block}><p>{problems.areas}</p>{repair("areas")}</div> : null}
            {news.invites ? (
              <Link className={styles.news} href="/buyer/invites"><strong>{countOf(news.invites, "invite")} waiting for your reply</strong><Icon name="chevron-right" size={20} /></Link>
            ) : null}
            {online && news.views.week ? <p className={styles.news}><span>{countOf(news.views.week, "seller")} opened your profile this week</span></p> : null}
            {isQuiet ? <Quiet answers={answers} places={places} verified={verified} /> : null}
            <Link className={styles.news} href={verified.href}>
              <span className="row-text"><strong>{verified.title}</strong><span className="meta">{verified.text}</span></span>
              <Icon name="chevron-right" size={20} />
            </Link>
          </Happening>
          <div className={styles.view}>
            <p className="meta">{online ? "What sellers see" : "What sellers will see"}</p>
            <BuyerView buyer={facts} edit={{ about: edit("about"), areas: edit("areas"), features: edit("features"), home: edit("home"), money: edit("money") }} />
          </div>
        </div>
        <LiveWhenSaved asOf={now.toISOString()} />
      </AskBeforeLeaving>
    </Page>
  );
}

/** Nobody has looked yet, and the one thing most likely to change that. Without a badge that is the link right below. */
function Quiet({ answers, places, verified }: { answers: BuyerAnswers; places: ChosenArea[]; verified: Verified }) {
  const hasRoom = answers.areas.length < MAX_AREAS && !answers.areas.some(({ slug }) => slug === COUNTY);
  return (
    <div className={styles.block}>
      <p>No seller has opened your profile yet. {hasRoom ? "Another place shows it to more of them." : verified.title === GET_VERIFIED ? null : "A higher price or fewer limits fit more homes."}</p>
      {hasRoom ? <EditPart answers={answers} className="button secondary sm" label="Add a place" part="areas" places={places} /> : null}
    </div>
  );
}

function Hidden({ changed, reason }: { changed: boolean; reason: string | null }) {
  return (
    <Alert title="Your profile is hidden." tone="bad">
      Sellers can&apos;t see it, and your chats are on hold.
      {reason ? <strong className={styles.reason}>{reason}</strong> : null}
      {changed ? "Thanks for the change. We're looking at it, and you'll see the result here." : "Change what is wrong below. We look at it again after you save, and tell you here."}
    </Alert>
  );
}

/** It was online and no longer is: all its places were closed, or something every profile needs is missing. */
function Offline({ children, problems }: { children: (field: string) => ReactNode; problems: OwnProfile["problems"] }) {
  const open = Object.entries(problems);
  return (
    <div className={styles.block}>
      <strong>Sellers can&apos;t find you</strong>
      {open.length ? open.map(([field, message]) => <div className={styles.problem} key={field}><p>{message}</p>{children(field)}</div>) : (
        <>
          <p className="soft">Your profile is complete again. Publish it, and sellers can find and invite you.</p>
          <PublishAgain />
        </>
      )}
    </div>
  );
}

/** Right after the first time: it worked, this is what sellers see now, and the best next step. */
export function JustPublished({ profile: { facts }, verified }: { profile: OwnProfile; verified: Verified }) {
  return (
    <Page width="narrow">
      <div className={styles.done}>
        <div>
          <h1>Sellers can find you now</h1>
          <p className="soft">When one of them invites you to a home, we email you, and you have {INVITE_HOURS} hours to reply. This is you on the map:</p>
        </div>
        <div className={styles.card}><CardPreview buyer={facts} /></div>
        <div className={styles.next}>
          <h2>{verified.title}</h2>
          <p className="soft">{verified.text}</p>
          <div className="cluster">
            <Link className="button" href={verified.href}>{verified.title === GET_VERIFIED ? "Add a document" : "See verification"}</Link>
            <Link className="button secondary" href="/buyer/profile">See my profile</Link>
          </div>
        </div>
      </div>
    </Page>
  );
}
