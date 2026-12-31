import type { Metadata } from "next";
import { Login, type LoginRoute } from "./login";

export const metadata: Metadata = {
  alternates: { canonical: "/login" },
  description: "Log in to LiberDoor, the private directory of home buyers in Los Angeles County.",
  title: "Log in",
};

export default function LoginPage(route: LoginRoute) { return <Login {...route} />; }
