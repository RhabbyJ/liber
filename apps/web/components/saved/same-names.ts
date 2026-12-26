/** The names that more than one of these people has. Their code tells them apart then. */
export function sameNames(people: { name: string }[]): ReadonlySet<string> {
  const names = people.map(({ name }) => name);
  return new Set(names.filter((name, index) => names.indexOf(name) !== index));
}
