import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

function encryptionKey() {
  const key = process.env.PAYMENT_ACCOUNT_ENCRYPTION_KEY?.trim();
  return key && /^[a-f0-9]{64}$/i.test(key) ? Buffer.from(key, "hex") : null;
}

// Domain separated, keyed equality checks for private identifiers.
export function privateFingerprint(kind: "phone" | "gift", value: string) {
  const key = encryptionKey();
  if (!key) return null;
  const indexKey = createHmac("sha256", key).update("aisubscr:index:v1:" + kind).digest();
  return createHmac("sha256", indexKey).update(value).digest("hex");
}

export function encryptPaymentPassword(id: string, password: string) {
  const key = encryptionKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id));
  const encrypted = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function decryptPaymentPassword(id: string, payload: string) {
  const key = encryptionKey();
  if (!key) return null;
  const bytes = Buffer.from(payload, "base64url");
  if (bytes.length < 29) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
