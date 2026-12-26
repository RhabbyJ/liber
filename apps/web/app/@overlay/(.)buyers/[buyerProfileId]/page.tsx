import { Buyer, buyerTitle, type BuyerRoute } from "../../../buyers/[buyerProfileId]/buyer";

export const generateMetadata = async (route: BuyerRoute) => ({ title: await buyerTitle(route, true) });

export default function BuyerOverMap(route: BuyerRoute) { return <Buyer {...route} preloads />; }
