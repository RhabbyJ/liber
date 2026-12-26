import { AuthLoading } from "../../../components/auth/auth-page";
import { Skeleton } from "../../../components/ui/feedback";

export default function ForgotCodeLoading() { return <AuthLoading description={<Skeleton height={48} />} fields={["code"]} lines={3} title="Check your email" />; }
