import { redirect } from "next/navigation";
import { getSession } from "@/server/auth";
import LoginForm from "@/components/LoginForm";

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return (
    <main className="flex min-h-full items-center justify-center bg-app px-4 py-10">
      <LoginForm />
    </main>
  );
}
