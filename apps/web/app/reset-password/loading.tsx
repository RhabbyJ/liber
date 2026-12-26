import { AuthLoading } from "../../components/auth/auth-page";

export default function ResetPasswordLoading() { return <AuthLoading description="Other devices will be logged out." fields={["hinted"]} title="Choose a new password" />; }
