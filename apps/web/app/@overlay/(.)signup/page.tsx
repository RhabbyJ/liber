import { SignUp, type SignUpRoute } from "../../signup/sign-up";

export const metadata = { title: "Create account" };

export default function SignUpOverPage(route: SignUpRoute) { return <SignUp {...route} over />; }
