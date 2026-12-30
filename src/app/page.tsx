import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import ChatApp from "@/components/chat/ChatApp";

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <ChatApp username={session.username} isAdmin={session.role === "admin"} />;
}
