import { NextRequest, NextResponse } from "next/server";
import { confirmOrderPayment } from "@/lib/payments/confirm";
import { getProviderByName } from "@/lib/payments";

const MAX_BODY = 64 * 1024;

function ack(provider: string, status: number, reason: string) {
  if (provider === "ALIPAY" || provider === "XIAODOU") {
    return new NextResponse(status === 200 ? "success" : "fail", {
      status,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return NextResponse.json(
    { code: status === 200 ? "SUCCESS" : "FAIL", reason },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

async function readBody(req: Request) {
  if (Number(req.headers.get("content-length")) > MAX_BODY) return null;
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, size);
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** Verify the gateway's original bytes before applying an idempotent payment notice. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: rawName } = await params;
  const provider = getProviderByName(rawName);
  if (!provider) return NextResponse.json({ code: "FAIL", reason: "unknown_provider" }, { status: 404 });

  const rawBodyBytes = await readBody(req);
  if (!rawBodyBytes) return ack(provider.name, 413, "body_too_large");

  const verified = await provider.verifyNotification({
    rawBody: new TextDecoder().decode(rawBodyBytes),
    rawBodyBytes,
    headers: req.headers,
    query: req.nextUrl.searchParams,
  });
  if (!verified.ok) {
    const status = verified.reason === "invalid_signature" ? 401 : 400;
    return ack(provider.name, status, verified.reason);
  }
  if (verified.ignored) return ack(provider.name, 200, "SUCCESS");

  const result = await confirmOrderPayment({
    orderId: verified.orderId,
    orderNo: verified.orderNo,
    provider: provider.name,
    providerEventId: verified.providerEventId,
    amountCents: verified.amountCents,
    method: verified.method,
    success: verified.success,
  });
  if (!result.ok) {
    const status = result.reason === "NOT_FOUND" ? 404 : 400;
    return ack(provider.name, status, result.reason);
  }
  return ack(provider.name, 200, "SUCCESS");
}

export function GET() {
  return NextResponse.json({ error: "method_not_allowed" }, { status: 405 });
}
