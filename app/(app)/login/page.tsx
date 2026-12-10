import { redirect } from "next/navigation";

// There is no separate log-in any more; old links open "My stays".
export default function Login() {
  redirect("/stays");
}
