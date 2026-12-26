// About text, without the library behind the input rules, so that a page can use it without loading that.

/** Whether there is anything to see. Some characters take no room, or leave only an empty space. */
export const hasSomething = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}\u115f\u1160\u2800\u3164\uffa0]/gu, "") !== "";
