import { redirect } from "next/navigation";
import { cache } from "react";
import { requireAdminUser } from "./session";
import { adminTotpState } from "./totp-policy";

export const getAdminPageContext = cache(async () => {
  try {
    const session = await requireAdminUser();
    const totp = await adminTotpState(session.userId!);
    return { session, totp };
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") redirect("/login?next=/admin");
    if (error instanceof Error && error.message === "FORBIDDEN") redirect("/");
    throw error;
  }
});

export async function requireAdminPage() {
  const { session, totp } = await getAdminPageContext();
  if (totp.blocked) redirect("/admin/security");
  return session;
}
