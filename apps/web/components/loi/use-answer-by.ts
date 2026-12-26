import { LOI_RESPONSE_HOURS } from "@liber/validators/src/loi-terms";
import { endTime } from "../../lib/format";
import { useNow } from "../ui/time";

/** Until when the other person can answer a version that goes out now: "Sat, Dec 26, 11:00 AM PT". */
export const useAnswerBy = () => endTime(new Date(useNow().getTime() + LOI_RESPONSE_HOURS * 3_600_000));
