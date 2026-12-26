"use client";

import { askForAccess } from "../server/admin/actions";
import { PressButton } from "./admin/press-button";

/** For a rejected seller, up to three times a week. The page shows afterwards that it is being checked. */
export const AskAgain = () => <PressButton action={askForAccess} className="button secondary sm">Ask again</PressButton>;
