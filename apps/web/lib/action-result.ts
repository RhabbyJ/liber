/**
 * What every server action answers. Expected refusals are values, not exceptions: `message` is written
 * for the person reading it, `errors` puts a message next to the field it belongs to (by input name).
 *
 * `next` is the page to go on to. The browser goes there by itself, and only for somebody who is still on the page they
 * pressed the button on. A redirect() would fetch back whoever has gone elsewhere: it is for logging in and out.
 */
export type ActionResult<T = unknown> =
  | { data?: T; link?: { href: string; label: string }; message?: string; next?: string; ok: true }
  | { code: string; errors?: Record<string, string>; message: string; /** There was no connection, so it was not even tried. */ offline?: true; ok: false };

/** A server action bound to a form: `useActionState` signature. */
export type FormAction<T = unknown> = (previous: ActionResult<T> | null, form: FormData) => Promise<ActionResult<T>>;
