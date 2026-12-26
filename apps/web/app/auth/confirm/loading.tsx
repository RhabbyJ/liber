import { AuthLoading } from "../../../components/auth/auth-page";
import { Skeleton } from "../../../components/ui/feedback";

export default function ConfirmLoading() { return <AuthLoading description={<Skeleton height={24} />} fields={["plain"]} title={<Skeleton height={40} width="80%" />} />; }
