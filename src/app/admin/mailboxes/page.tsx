import { notFound } from "next/navigation";
import { isStaging } from "@/lib/site";
import { requireAdminPage } from "@/lib/admin-page";
import { mailData } from "@/lib/mailboxes";
import { MailboxPanel } from "./panel";
import "./mail.css";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ item?: string; auth?: string }>;
}) {
  if (!isStaging()) notFound();
  const session = await requireAdminPage();
  const { item, auth } = await searchParams;
  const data = await mailData(typeof item === "string" ? item : "", session.userId!);
  if (item && !data.box) notFound();
  return <MailboxPanel key={item || "list"} data={data} auth={auth} />;
}
