import { AuthLoading } from "../../components/auth/auth-page";

export default function ForgotPasswordLoading() { return <AuthLoading description="We'll email you a code to choose a new one." fields={["plain"]} lines={1} title="Forgot your password?" />; }
