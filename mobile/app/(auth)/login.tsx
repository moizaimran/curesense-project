// The sign-in screen lives at "/" (app/index.tsx). This route only exists so
// old links to /login still land somewhere useful.
import { Redirect } from "expo-router";

export default function LoginRedirect() {
  return <Redirect href="/" />;
}
