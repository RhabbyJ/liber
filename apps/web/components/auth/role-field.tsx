"use client";

import type { SignupRole } from "@liber/validators/src/account";
import { useEffect, useState } from "react";
import { Field, Segments } from "../ui/form";
import { keepTyped, typed } from "./typed";

const ROLES = [{ label: "Buy a home", value: "buyer" }, { label: "Sell a home", value: "seller" }, { label: "Both", value: "both" }];

const LIBER = "Buyers say what they want, and sellers invite them.";
/** What comes right after signing up. Each fits one line on a phone, so nothing moves with the choice. */
const NEXT: Record<SignupRole, string> = {
  both: "Say what you want, and add the home you're selling.",
  buyer: "Say what you want. Sellers can then invite you.",
  seller: "Add your home. We check it, then you invite buyers.",
};

/** The one question of a sign-up. It is asked once. */
export function RoleField({ defaultValue, forBuyers = false }: { defaultValue?: SignupRole; /** They pressed somebody on the list. */ forBuyers?: boolean }) {
  const [chosen, setChosen] = useState(defaultValue);

  // On the page before.
  useEffect(() => {
    const before = typed().role;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server cannot know it, and the first picture has to be the server's
    if (before && before.asked === defaultValue) setChosen(before.chosen);
  }, [defaultValue]);

  function choose(role: SignupRole) {
    setChosen(role);
    keepTyped({ role: { asked: defaultValue, chosen: role } });
  }

  return (
    <Field group hint={forBuyers && chosen === "seller" ? "Only sellers open buyers. Do you want to buy? Choose that." : chosen ? NEXT[chosen] : LIBER} label="How will you use LiberDoor?" name="role">
      <Segments block onValue={(value) => choose(value as SignupRole)} options={ROLES} value={chosen ?? ""} />
    </Field>
  );
}
