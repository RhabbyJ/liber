/** Somebody as other people see them: "Maya R." on their own colour. Never carries an account id. */
export type Person = {
  /** Tells two people of the same name apart. Shown once per page at most. */
  code: string;
  /** Which of the avatar colours. */
  color: number;
  name: string;
};

/** "Maya" from "Maya R.", for the middle of a sentence. */
export const firstName = ({ name }: Pick<Person, "name">) => name.split(" ")[0]!;
