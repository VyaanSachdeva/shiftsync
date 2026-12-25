import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/dal";

/** Entry point: send each role to its home screen. */
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  redirect(user.role === "ADMIN" ? "/admin" : "/my-shifts");
}
