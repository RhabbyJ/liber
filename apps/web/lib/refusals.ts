/** What passes by itself: the same thing is worth another try a little later. The codes come from server/core/errors.ts. */
export const passes = (code: string) => ["FAILED", "RATE_LIMITED", "UNAVAILABLE"].includes(code);

/** Nobody is logged in here anymore, or somebody else is. Trying again helps only after a new login. */
export const needsLogin = (code: string) => ["OTHER_PERSON", "SIGNED_OUT"].includes(code);
