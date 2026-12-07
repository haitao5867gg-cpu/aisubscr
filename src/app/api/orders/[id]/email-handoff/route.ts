import { NextResponse } from "next/server";
import { readEmailHandoff } from "@/lib/email-handoff";
import { getSession } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) return NextResponse.json({ ok: false }, { status: 401, headers });
  const handoff = await readEmailHandoff((await params).id, session.userId);
  if (!handoff) return NextResponse.json({ ok: false }, { status: 404, headers });
  return NextResponse.json(handoff, { headers });
}
