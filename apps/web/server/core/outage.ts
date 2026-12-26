import { summarizeError } from "../error-summary";
import { unavailable } from "./errors";

/**
 * How Prisma and its driver say that there is no way to the database, or no room left in it. The question itself was
 * fine. P2028: no transaction could begin in time, or it took too long.
 */
const CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024", "P2028"]);
const KINDS = new Set(["ConnectionClosed", "DatabaseNotReachable", "SocketTimeout", "TooManyConnections"]);
/** What the driver itself throws has no code: a connection that hangs, or all of them are taken. */
const WORDS = /Connection terminated|Query read timeout|timeout exceeded when trying to connect|timeout expired/;

function isOutage(error: unknown) {
  const { code = "", dbCode = "" } = summarizeError(error);
  const { meta } = Object(error) as { meta?: { driverAdapterError?: { cause?: { kind?: string } } } };
  // 08: the connection broke. 57P01 to 57P03: the server is going down or starting. 55P03, 57014: it waited too long for
  // somebody else's change, or needed too long itself, see inTransaction().
  return CODES.has(code) || KINDS.has(meta?.driverAdapterError?.cause?.kind ?? "") || /^(08...|55P03|57014|57P0[123])$/.test(dbCode)
    || (error instanceof Error && WORDS.test(error.message));
}

/** An outage is no fault: nothing is wrong with what somebody did, and it works again in a minute. Anything else stays what it is. */
export const asOutage = (error: unknown) => (isOutage(error) ? unavailable(error) : error);

/** For pages that guests open. Everybody else hears of an outage from getSessionUser() already. */
export const reach = <T>(work: Promise<T>) => work.catch((error: unknown) => { throw asOutage(error); });
