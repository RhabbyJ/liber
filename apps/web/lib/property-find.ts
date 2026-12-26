import { plainText } from "./area-search";
import { shortStreet } from "./property-address-text";

/** Finds a home by what somebody remembers of its address: every word begins one of the words of the home, "north" like "N". */
export function findsHome(typed: string) {
  const asked = [typed, shortStreet(typed)].map((text) => plainText(text).split(" "));
  return (address: string) => {
    const words = ` ${plainText(address)}`;
    return asked.some((parts) => parts.every((part) => words.includes(` ${part}`)));
  };
}
