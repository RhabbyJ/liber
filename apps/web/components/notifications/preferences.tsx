"use client";

import { useRef, useState } from "react";
import { topicsFor } from "../../lib/notification-topics";
import type { AppRole } from "../../server/authz";
import { saveEmailPreference } from "../../server/notify/actions";
import type { EmailPreferences, EmailTopic } from "../../server/notify/preferences";
import { call } from "../ui/call";
import { toast, toastRefusal } from "../ui/toast";

/** Switches for the emails that matter to these roles. Each one saves at once. */
export function NotificationPreferences({ preferences, roles }: { preferences: EmailPreferences; roles: AppRole[] }) {
  const [wanted, setWanted] = useState(preferences);
  const saved = useRef(preferences);

  async function change(topic: EmailTopic, on: boolean) {
    const show = (value: boolean) => setWanted((current) => ({ ...current, [topic]: value }));
    show(on);
    const result = await call(saveEmailPreference, { on, topic });
    if (result.ok) {
      saved.current = { ...saved.current, [topic]: on };
      return toast("Saved");
    }
    // Pressed twice in a row, the second may fail after the first was saved: the switch shows what holds.
    show(saved.current[topic]);
    toastRefusal(result);
  }

  return (
    <div className="stack">
      <ul className="rows">
        {topicsFor(roles).map(({ covers, label, topic }) => (
          <li key={topic}>
            <label className="row">
              <span className="row-text"><strong>{label}</strong><span className="soft">{covers}</span></span>
              <input
                autoComplete="off"
                checked={wanted[topic]}
                className="switch"
                onChange={(event) => void change(topic, event.currentTarget.checked)}
                role="switch"
                type="checkbox"
              />
            </label>
          </li>
        ))}
      </ul>
      <p className="meta">
        {roles.includes("BUYER") ? "Everything about logging in, your account's safety and whether sellers can find you is always sent."
          : "Everything about logging in and your account's safety is always sent."}
      </p>
    </div>
  );
}
