import { AuthLoading } from "../../../components/auth/auth-page";
import { Skeleton } from "../../../components/ui/feedback";

export default function VerifyLoading() { return <AuthLoading description={<Skeleton height={48} />} fields={["code"]} lines={3} title="Confirm your email" />; }
