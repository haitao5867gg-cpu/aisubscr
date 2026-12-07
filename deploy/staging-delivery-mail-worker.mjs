const MAX_BODY_BYTES = 16_384;
const DELIVERY_SUBJECT = "你的 Claude 账号已交付";

async function authorized(header, expected) {
  const match = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(header ?? "");
  if (!match || !/^[a-f0-9]{64}$/.test(expected ?? "")) return false;
  const submitted = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(match[1])));
  const configured = expected.match(/../g).map((hex) => Number.parseInt(hex, 16));
  let mismatch = 0;
  for (let index = 0; index < submitted.length; index++) mismatch |= submitted[index] ^ configured[index];
  return mismatch === 0;
}

const deliveryWorker = {
  async fetch(request, env) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/send") {
      return new Response(null, { status: 404 });
    }
    if (!await authorized(request.headers.get("Authorization"), env.DELIVERY_KEY_SHA256)) {
      return Response.json({ outcome: "rejected" }, { status: 401 });
    }
    const length = Number(request.headers.get("Content-Length"));
    if (!Number.isSafeInteger(length) || length < 1 || length > MAX_BODY_BYTES) {
      return Response.json({ outcome: "rejected" }, { status: 413 });
    }
    const mail = await request.json().catch(() => null);
    if (mail?.to !== env.DELIVERY_RECIPIENT || mail?.subject !== DELIVERY_SUBJECT ||
        typeof mail.text !== "string" || !mail.text || typeof mail.html !== "string" || !mail.html) {
      return Response.json({ outcome: "rejected" }, { status: 400 });
    }

    try {
      const receipt = await env.DELIVERY_MAIL.send({
        from: env.DELIVERY_FROM,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
      return Response.json({ outcome: "accepted", messageId: receipt.messageId });
    } catch (error) {
      const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code) ? error.code : "UNKNOWN";
      console.error("Staging delivery email", { code });
      if (code === "E_RATE_LIMIT_EXCEEDED" || code === "E_DAILY_LIMIT_EXCEEDED") {
        return Response.json({ outcome: "retry" }, { status: 429 });
      }
      return Response.json({ outcome: "uncertain" }, { status: 502 });
    }
  },
};

export default deliveryWorker;
