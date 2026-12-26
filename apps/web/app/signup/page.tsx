import type { Metadata } from "next";
import { SignUp, type SignUpRoute } from "./sign-up";

export const metadata: Metadata = {
  alternates: { canonical: "/signup" },
  description: "Tell sellers in Los Angeles County what home you're looking for, or find buyers for the home you're selling.",
  title: "Create account",
};

export default function SignUpPage(route: SignUpRoute) { return <SignUp {...route} />; }
