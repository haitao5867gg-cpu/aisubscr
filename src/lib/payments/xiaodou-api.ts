import { createHash, createPrivateKey, createPublicKey, randomUUID, sign, verify, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { isStaging } from "../site";

const API_PATH = "/api/open/v1";
const JSON_TYPE = "application/json";

type SandboxConfig = {
  origin: string;
  appId: string;
  merchantKeyId: string;
  privateKey: KeyObject;
  platformKeys: Map<string, KeyObject>;
};

export function xiaodouSandboxConfig(): SandboxConfig | null {
  if (!isStaging() || process.env.XIAODOU_SANDBOX_ENABLED !== "true") return null;
  const appId = process.env.XIAODOU_SANDBOX_APP_ID?.trim() ?? "";
  const privateKeyFile = process.env.XIAODOU_SANDBOX_PRIVATE_KEY_FILE;
  const platformKeysFile = process.env.XIAODOU_SANDBOX_PLATFORM_KEYS_FILE;
  if (!/^xdop_[A-Za-z0-9]{16}$/.test(appId) || !privateKeyFile || !platformKeysFile) return null;

  try {
    const base = new URL(process.env.XIAODOU_SANDBOX_BASE_URL ?? "");
    const path = base.pathname.replace(/\/$/, "");
    if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) return null;
    if (path && path !== API_PATH) return null;

    const privateKey = createPrivateKey(readFileSync(privateKeyFile));
    const merchantPublicKey = createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString().trim();
    if (!isRsaSigningKey(privateKey)) return null;

    const keys: unknown = JSON.parse(readFileSync(platformKeysFile, "utf8"));
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) return null;
    const platformKeys = new Map<string, KeyObject>();
    for (const [id, pem] of Object.entries(keys)) {
      if (!/^[A-Za-z0-9._-]{1,128}$/.test(id) || typeof pem !== "string" || !pem.trim().startsWith("-----BEGIN PUBLIC KEY-----")) return null;
      const publicKey = createPublicKey(pem);
      if (!isRsaSigningKey(publicKey)) return null;
      platformKeys.set(id, publicKey);
    }
    if (platformKeys.size === 0) return null;

    return {
      origin: base.origin,
      appId,
      merchantKeyId: `mkid_${sha256(merchantPublicKey).slice(0, 16)}`,
      privateKey,
      platformKeys,
    };
  } catch {
    return null;
  }
}

function isRsaSigningKey(key: KeyObject) {
  const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  return key.asymmetricKeyType === "rsa" && bits >= 2048 && bits <= 4096;
}

function sha256(body: string | Uint8Array) {
  return createHash("sha256").update(body).digest("hex");
}

function isFreshTimestamp(value: string) {
  return /^\d{1,10}$/.test(value) && Math.abs(Math.floor(Date.now() / 1000) - Number(value)) <= 300;
}

function verifySignature(key: KeyObject | undefined, message: string, signature: string) {
  if (!key || !/^[A-Za-z0-9+/]{1,704}={0,2}$/.test(signature) || signature.length % 4 !== 0) return false;
  return verify("RSA-SHA256", Buffer.from(message), key, Buffer.from(signature, "base64"));
}

export function verifyXiaodouEvent(config: SandboxConfig, headers: Headers, body: Uint8Array) {
  const eventId = headers.get("x-xd-webhook-event-id") ?? "";
  const eventType = headers.get("x-xd-webhook-event-type") ?? "";
  const timestamp = headers.get("x-xd-webhook-timestamp") ?? "";
  const nonce = headers.get("x-xd-webhook-nonce") ?? "";
  const keyId = headers.get("x-xd-webhook-key-id") ?? "";
  const signature = headers.get("x-xd-webhook-signature") ?? "";
  if (!/^wev_[a-f0-9]{24}$/.test(eventId) || !isFreshTimestamp(timestamp) || !nonce || !eventType) return null;

  const message = ["XD-Webhook-v1", eventId, eventType, timestamp, nonce, keyId, sha256(body)].join("\n");
  return verifySignature(config.platformKeys.get(keyId), message, signature) ? { eventId, eventType } : null;
}

export class XiaodouRequestError extends Error {
  constructor(readonly code: string, readonly requestId: string, readonly status: number, readonly signed = false) {
    super(code);
    this.name = "XiaodouRequestError";
  }
}

function verifyResponse(config: SandboxConfig, res: Response, bytes: Uint8Array, requestId: string) {
  const signature = res.headers.get("x-xd-response-sign") ?? "";
  const keyId = res.headers.get("x-xd-response-key-id") ?? "";
  const timestamp = res.headers.get("x-xd-response-timestamp") ?? "";
  const nonce = res.headers.get("x-xd-response-nonce") ?? "";
  if (!signature && !keyId && !timestamp && !nonce && !res.ok) return false;

  const contentType = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  const message = ["XD-Response-v1", String(res.status), contentType, requestId, timestamp, nonce, keyId, sha256(bytes)].join("\n");
  if (res.headers.get("x-xd-request-id") !== requestId || !nonce || !isFreshTimestamp(timestamp) ||
    !verifySignature(config.platformKeys.get(keyId), message, signature)) {
    throw new XiaodouRequestError("INVALID_RESPONSE_SIGNATURE", requestId, res.status);
  }
  return true;
}

export async function xiaodouRequest(
  config: SandboxConfig,
  method: "GET" | "POST",
  endpoint: string,
  payload?: Record<string, string | number>,
) {
  const path = API_PATH + endpoint;
  const body = payload ? JSON.stringify(payload) : "";
  const bodyHash = sha256(body);
  // The order number handles business replay. This ID handles an identical create request,
  // including a retry after a timeout. A changed payer IP keeps the same business identity.
  const requestId = endpoint === "/payments" ? `create-${bodyHash}` : randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID();
  const contentType = method === "POST" ? JSON_TYPE : "";
  const message = [
    "XD-Signature-v1", method, path, "", timestamp, nonce, config.appId, config.merchantKeyId,
    requestId, contentType, bodyHash,
  ].join("\n");
  const headers = new Headers({
    "x-xd-app-id": config.appId,
    "x-xd-key-id": config.merchantKeyId,
    "x-xd-request-id": requestId,
    "x-xd-timestamp": timestamp,
    "x-xd-nonce": nonce,
    "x-xd-sign": sign("RSA-SHA256", Buffer.from(message), config.privateKey).toString("base64"),
  });
  if (contentType) headers.set("content-type", contentType);

  let response: Response;
  let bytes: Buffer;
  try {
    response = await fetch(config.origin + path, {
      method, headers, body: body || undefined, cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(7_000),
    });
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new XiaodouRequestError("GATEWAY_UNAVAILABLE", requestId, 503);
  }

  const signed = verifyResponse(config, response, bytes, requestId);
  let data: unknown;
  try {
    data = JSON.parse(bytes.toString("utf8"));
  } catch {
    data = null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new XiaodouRequestError("INVALID_RESPONSE_BODY", requestId, response.status, signed);
  }
  const record = data as Record<string, unknown>;
  if (!response.ok) {
    const code = typeof record.code === "string" && /^OPEN_API_[A-Z0-9_]{1,80}$/.test(record.code) ? record.code : "GATEWAY_ERROR";
    const traceId = typeof record.requestId === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(record.requestId)
      ? record.requestId
      : requestId;
    throw new XiaodouRequestError(code, traceId, response.status, signed);
  }
  if (record.requestId !== requestId) {
    throw new XiaodouRequestError("RESPONSE_REQUEST_MISMATCH", requestId, response.status, signed);
  }
  return { data: record, requestId, status: response.status };
}
