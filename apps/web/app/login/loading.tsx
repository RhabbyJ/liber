import { AuthLoading } from "../../components/auth/auth-page";
import { LoginReason, LoginTitle } from "../../components/auth/login-words";

export default function LoginLoading() { return <AuthLoading description={<LoginReason />} fields={["plain", "plain"]} lines={2} title={<LoginTitle />} />; }
