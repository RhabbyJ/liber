import type { Person } from "../../lib/person";
import { avatarInitials } from "../../lib/avatar-variant";
import { Icon } from "../icon";

/** Initials on the person's own colour. Only decoration: the name always stands beside it. */
export function Avatar({ person, size = 40 }: { person: Pick<Person, "color" | "name">; size?: number }) {
  return (
    <span aria-hidden className="avatar" data-color={person.color} style={{ "--size": `${size}px` } as React.CSSProperties}>
      {avatarInitials(person.name) || <Icon name="user" size={Math.round(size * 0.5)} />}
    </span>
  );
}
