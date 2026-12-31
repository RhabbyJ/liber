"use client";

import Link from "next/link";
import { money } from "../../lib/format";
import { firstName } from "../../lib/person";
import { endConversation } from "../../server/messaging/actions";
import { Icon } from "../icon";
import { BlockButton } from "../people/block-button";
import { ConfirmButton } from "../ui/confirm-button";
import { Popover } from "../ui/popover";
import type { Chat } from "./chat";
import { ChatChanges } from "./chat-changes";
import styles from "./chat-head.module.css";
import { afterForm } from "./sync";

/** Everything about the chat as a whole. `onReport` is missing while the other person has not written anything. */
export function ChatMenu({ chat, onDetails, onReport }: { chat: Chat; onDetails: () => void; onReport?: () => void }) {
  const { answered, blocked, id, letter, person, role, state } = chat;
  /** Both have agreed on terms, and they still stand. */
  const agreed = letter?.tone === "good" ? letter : null;
  const name = firstName(person);
  const again = () => void afterForm(id);
  // What nobody has answered is declined or withdrawn, at the foot of the chat.
  const mayEnd = state.kind === "open" || (state.kind === "hold" && answered);
  return (
    <Popover
      align="end" label="Chat" role="menu" rootClassName={styles.menu}
      trigger={(props) => <button {...props} aria-label="Chat menu" className="icon-button"><Icon name="more" size={22} /></button>}
    >
      {(close) => (
        <>
          <button className={`menu-item ${styles.narrowOnly}`} onClick={() => { close(); onDetails(); }} role="menuitem" type="button">Details</button>
          <ChatChanges chat={chat} close={close} open />
          {onReport || mayEnd || !blocked ? <div className="menu-line" /> : null}
          {onReport ? <button className="menu-item" onClick={() => { close(); onReport(); }} role="menuitem" type="button">Report {name}</button> : null}
          {mayEnd ? (
            <ConfirmButton action={endConversation} cancel="Keep it" className="menu-item final" confirm="End chat" fields={{ conversationId: id }} label="End chat" onSuccess={again} title="End this chat?">
              {agreed ? (
                <>
                  <p>The terms you both agreed on{agreed.price ? ` for ${money(agreed.price)}` : ""} end with it, neither of you can write here anymore, and {name} is told.</p>
                  <p>If the sale fell through, <Link className="link" href={agreed.href}>say so on the LOI</Link> instead. Then the chat stays open.</p>
                </>
              ) : <p>Neither of you can write here anymore. Planned tours and an open LOI end with it, and {name} is told.</p>}
              <p>{role === "BUYER" ? `Only a new invite from ${name} can start it again.` : `You can invite ${name} again later.`} The messages stay readable for you both.</p>
            </ConfirmButton>
          ) : null}
          {blocked ? null : <BlockButton className="menu-item final" name={name} onBlocked={again} target={{ conversationId: id }} />}
        </>
      )}
    </Popover>
  );
}
