import { dayName } from "../../lib/format";

/** The newest first, under the day they were opened. `openedAt`: when each of them was, by id. */
export function byDay<Card extends { id: string }>(cards: Card[], openedAt: ReadonlyMap<string, string>, now: Date) {
  const at = ({ id }: Card) => openedAt.get(id)!;
  const days = new Map<string, Card[]>();
  for (const card of [...cards].sort((a, b) => Number(at(a) < at(b)) - Number(at(a) > at(b)))) {
    const title = dayName(at(card), now);
    days.set(title, [...days.get(title) ?? [], card]);
  }
  return [...days].map(([title, some]) => ({ cards: some, title }));
}
