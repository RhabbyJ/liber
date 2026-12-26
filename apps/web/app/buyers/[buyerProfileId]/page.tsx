import { Buyer, buyerTitle, type BuyerRoute } from "./buyer";

export const generateMetadata = async (route: BuyerRoute) => ({ title: await buyerTitle(route, false) });

export default function BuyerPage(route: BuyerRoute) { return <Buyer {...route} preloads={false} />; }
