import { redirect } from "next/navigation";
import { getSession } from "@/server/auth";
import LoginForm from "@/components/LoginForm";

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-4 bg-app px-4 py-10">
      <LoginForm />
      <p className="max-w-sm text-center text-xs text-muted">
        An AI assistant for Alumnx AI Labs. Answers come from the Alumnx Knowledge Base and are fact-checked, but can still
        be wrong: confirm important details with support@alumnx.com. Please don&apos;t share passwords or ID numbers in chat.
      </p>
    </main>
  );
}
