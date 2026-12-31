/**
 * While only the team uses LiberDoor, everybody who signs in is an admin and an approved seller, and homes and badges can be
 * given for testing. The owner turned this on for production on 2026-10-16, until launch. Nothing but this exact value
 * does it, and `npm run readiness -- --launch` fails while it is on.
 */
export function testingMode(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.LIBER_PRODUCTION_TESTING_MODE === "enabled-until-launch";
}
