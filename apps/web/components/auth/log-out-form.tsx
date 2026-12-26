"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";
import { toast } from "../ui/toast";

/** Logs this device out with the button inside. With `next` it goes on there once somebody has logged in again. */
export function LogOutForm({ children, next, ...form }: { next?: string } & Omit<ComponentProps<"form">, "action" | "method" | "onSubmit">) {
  return (
    <form
      {...form}
      action="/logout"
      method="post"
      onSubmit={(event) => {
        // The browser would leave the page for one of its own that says so.
        if (navigator.onLine) return;
        event.preventDefault();
        toast("You're offline. Try again when you're connected.");
      }}
    >
      {next ? <input name="next" type="hidden" value={next} /> : null}
      {children}
    </form>
  );
}

/** On a page that may belong to another account of the same person, see <LoggedInAs>. It leads back to this very page. */
export function UseAnotherAccount() {
  const search = useSearchParams().toString();
  return <LogOutForm next={`${usePathname()}${search ? `?${search}` : ""}`}><button className="link" type="submit">Use another account</button></LogOutForm>;
}
