import type { BuyerPage } from "../../server/buyers/buyer-page";
import { Page } from "../ui/page";
import { BuyerBody } from "./buyer-body";
import { CurrentPage } from "./current-page";

/** A buyer for a seller. The frame comes from the server, the rest from what was read last. */
export function BuyerDetails({ page }: { page: BuyerPage }) {
  return <CurrentPage key={page.buyer.id} page={page}><Page width="wide"><BuyerBody /></Page></CurrentPage>;
}
