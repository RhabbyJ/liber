import { Login, type LoginRoute } from "../../login/login";

export const metadata = { title: "Log in" };

export default function LoginOverPage(route: LoginRoute) { return <Login {...route} over />; }
