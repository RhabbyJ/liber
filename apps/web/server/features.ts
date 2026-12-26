const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Whether messaging or letters of intent are on for these people. The setting is "*" for everybody, or a list of
 * account ids; then both people of a conversation have to be on it. Anything malformed switches the feature off.
 */
export function featureOn(feature: "LOI" | "MESSAGING", ...userIds: string[]) {
  if (process.env[`LIBER_${feature}_V1_ENABLED`]?.trim().toLowerCase() !== "true") return false;
  const people = (process.env[`LIBER_${feature}_V1_COHORT_USER_IDS`] ?? "").split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (people.length === 1 && people[0] === "*") return true;
  return people.length > 1 && people.every((id) => UUID.test(id)) && userIds.every((id) => people.includes(id.toLowerCase()));
}
