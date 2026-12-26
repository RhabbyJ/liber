import { isIP } from "node:net";

/** The visitor's address, only from Vercel's own headers: anybody can send the others. */
export function clientIpFromHeaders(headers: Pick<Headers, "get">) {
  if (process.env.VERCEL !== "1") return "unknown-ip";
  const value = (headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? headers.get("x-real-ip"))?.trim();
  if (!value || value.length > 45 || !isIP(value)) return "unknown-ip";
  return isIP(value) === 6 ? network(value) : value;
}

/** A visitor has a whole /64 network of IPv6 addresses to themselves, so all of those count as one. */
function network(address: string) {
  const [start = [], end = []] = new URL(`http://[${address}]`).hostname.slice(1, -1).split("::").map((half) => half.split(":").filter(Boolean));
  const groups = [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end];
  // An IPv4 address written as IPv6.
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") return groups.slice(6).map((group) => Number.parseInt(group, 16)).flatMap((pair) => [pair >> 8, pair & 255]).join(".");
  return `${groups.slice(0, 4).join(":")}::/64`;
}
