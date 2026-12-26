/** The one secret of our own: behind the counters of every limit, the notes that browsers keep for us and the links that stop a mail. */
export function pepper() {
  const secret = process.env.AUTH_RATE_LIMIT_PEPPER ?? "";
  if (secret.length < 32) throw new Error("AUTH_RATE_LIMIT_PEPPER must have at least 32 characters.");
  return secret;
}
