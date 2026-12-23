import {
  createCipheriv, createECDH, createPrivateKey, createPublicKey, createSign,
  hkdfSync, randomBytes,
} from "crypto";
import { badRequest } from "./errors";
import { assertPublicUrl, assertUrlShape } from "./netguard";

// Web Push (RFC 8030) with VAPID (RFC 8292) and aes128gcm payload
// encryption (RFC 8291). Needs PULSE_VAPID_PUBLIC_KEY,
// PULSE_VAPID_PRIVATE_KEY (base64url raw P-256 keys: the public key is
// the 65 byte uncompressed point, the private key is the 32 byte
// scalar) and PULSE_VAPID_SUBJECT in the server environment. Without
// them a send attempt reports not configured instead of pretending a
// push was sent.

export type PushSubscription = {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
};

export type PushSendResult = {
  delivered: boolean;
  status: string;
  // True when the subscription can never work again (push service said
  // 404 or 410, or the stored subscription is not valid), so the caller
  // removes it instead of retrying it on every rule fire.
  gone: boolean;
};

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function decodeBase64url(value: string): Buffer | null {
  if (!BASE64URL.test(value)) return null;
  try {
    return Buffer.from(value, "base64url");
  } catch {
    return null;
  }
}

// A P-256 uncompressed point that is really on the curve.
function isValidP256Point(bytes: Buffer): boolean {
  if (bytes.length !== 65 || bytes[0] !== 0x04) return false;
  try {
    createPublicKey({
      key: {
        kty: "EC", crv: "P-256",
        x: bytes.subarray(1, 33).toString("base64url"),
        y: bytes.subarray(33, 65).toString("base64url"),
      },
      format: "jwk",
    });
    return true;
  } catch {
    return false;
  }
}

// Validates a browser PushSubscription before it is stored or used.
// Returns the clean shape that gets stored, nothing else from the
// caller is kept. Throws a 400 with the reason when invalid.
export function validatePushSubscription(raw: unknown): PushSubscription {
  const sub = (raw && typeof raw === "object" && !Array.isArray(raw))
    ? raw as Record<string, unknown> : {};
  const endpoint = typeof sub.endpoint === "string" ? sub.endpoint.trim() : "";
  if (!endpoint) throw badRequest("Add the push subscription");
  if (endpoint.length > 2000) throw badRequest("That push endpoint is too long");
  const url = assertUrlShape(endpoint);
  // Real push services are https only. Plain http is accepted only in
  // the operator's local sink test mode, the same switch the outbound
  // address guard uses, so production storage stays https only.
  if (url.protocol !== "https:" && process.env.PULSE_ALLOW_LOCAL_SINKS !== "true") {
    throw badRequest("Push endpoints must use https");
  }
  const keys = (sub.keys && typeof sub.keys === "object" && !Array.isArray(sub.keys))
    ? sub.keys as Record<string, unknown> : {};
  const p256dh = typeof keys.p256dh === "string" ? keys.p256dh.trim() : "";
  const auth = typeof keys.auth === "string" ? keys.auth.trim() : "";
  if (!p256dh || p256dh.length > 120) {
    throw badRequest("That push subscription key is missing or too long");
  }
  const p256dhBytes = decodeBase64url(p256dh);
  if (!p256dhBytes || !isValidP256Point(p256dhBytes)) {
    throw badRequest("That push subscription key is not a valid P-256 key");
  }
  if (!auth || auth.length > 64) {
    throw badRequest("That push subscription auth secret is missing or too long");
  }
  const authBytes = decodeBase64url(auth);
  if (!authBytes || authBytes.length !== 16) {
    throw badRequest("That push subscription auth secret must decode to 16 bytes");
  }
  const expirationTime = typeof sub.expirationTime === "number"
    && Number.isFinite(sub.expirationTime) ? sub.expirationTime : null;
  return {
    endpoint,
    expirationTime,
    keys: {
      p256dh: p256dhBytes.toString("base64url"),
      auth: authBytes.toString("base64url"),
    },
  };
}

// The configured VAPID public key, or null when missing or malformed.
// This is the value the browser passes as applicationServerKey.
export function vapidPublicKey(): string | null {
  const publicKey = (process.env.PULSE_VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.PULSE_VAPID_PRIVATE_KEY || "").trim();
  if (!publicKey || !privateKey) return null;
  const publicBytes = decodeBase64url(publicKey);
  const privateBytes = decodeBase64url(privateKey);
  if (!publicBytes || !isValidP256Point(publicBytes)) return null;
  // A scalar with a leading zero byte is sometimes stored shorter;
  // it is the same key once left padded to 32 bytes.
  if (!privateBytes || privateBytes.length === 0 || privateBytes.length > 32) return null;
  // The private key must actually derive the configured public key,
  // otherwise every push would fail signing at send time.
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.concat([
      Buffer.alloc(32), privateBytes,
    ]).subarray(-32));
    if (!ecdh.getPublicKey().equals(publicBytes)) return null;
  } catch {
    return null;
  }
  return publicBytes.toString("base64url");
}

// Truncates to a byte budget without splitting a UTF-8 sequence, so a
// message full of multibyte characters cannot push the encrypted
// record past the size a push service accepts.
export function truncateUtf8(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= maxBytes) return text;
  let end = Math.max(0, maxBytes);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  while (end > 0) {
    try {
      return decoder.decode(bytes.subarray(0, end));
    } catch {
      end -= 1;
    }
  }
  return "";
}

// RFC 8291 aes128gcm encryption of one payload for one subscription.
// Exported so tests can decrypt the record and prove the payload.
export function encryptPushPayload(
  subscription: PushSubscription, payloadText: string,
): Buffer {
  const uaPublic = Buffer.from(subscription.keys.p256dh, "base64url");
  const authSecret = Buffer.from(subscription.keys.auth, "base64url");
  const ecdh = createECDH("prime256v1");
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const salt = randomBytes(16);
  const cek = Buffer.from(hkdfSync(
    "sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16,
  ));
  const nonce = Buffer.from(hkdfSync(
    "sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12,
  ));
  // 3000 payload bytes stays well inside one 4096 byte record once the
  // header, key id, delimiter and auth tag are added.
  const plain = Buffer.concat([
    Buffer.from(truncateUtf8(payloadText, 3000), "utf8"), Buffer.from([2]),
  ]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([
    cipher.update(plain), cipher.final(), cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, encrypted]);
}

function vapidAuthorization(origin: string, publicKey: string): string {
  const privateKey = (process.env.PULSE_VAPID_PRIVATE_KEY || "").trim();
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const signingInput = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({
    aud: origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: process.env.PULSE_VAPID_SUBJECT || "mailto:admin@example.com",
  })}`;
  const publicRaw = Buffer.from(publicKey, "base64url");
  const jwk = {
    kty: "EC", crv: "P-256",
    x: publicRaw.subarray(1, 33).toString("base64url"),
    y: publicRaw.subarray(33, 65).toString("base64url"),
    d: Buffer.concat([
      Buffer.alloc(32), Buffer.from(privateKey, "base64url"),
    ]).subarray(-32).toString("base64url"),
  };
  const signer = createSign("SHA256");
  signer.update(signingInput);
  const signature = signer.sign({
    key: createPrivateKey({ key: jwk, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${signingInput}.${signature.toString("base64url")}, k=${publicKey}`;
}

export async function sendWebPush(
  rawSubscription: unknown, payloadText: string,
): Promise<PushSendResult> {
  let subscription: PushSubscription;
  try {
    subscription = validatePushSubscription(rawSubscription);
  } catch (error) {
    return {
      delivered: false, gone: true,
      status: `stored subscription invalid: ${
        error instanceof Error ? error.message : "unreadable"}`.slice(0, 200),
    };
  }
  const publicKey = vapidPublicKey();
  if (!publicKey) {
    return {
      delivered: false, gone: false,
      status: "web push is not configured on this server (VAPID keys missing)",
    };
  }
  try {
    const checked = await assertPublicUrl(subscription.endpoint);
    const body = encryptPushPayload(subscription, payloadText);
    const origin = `${checked.protocol}//${checked.host}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(checked, {
        method: "POST", redirect: "manual", signal: controller.signal,
        headers: {
          "content-type": "application/octet-stream",
          "content-encoding": "aes128gcm", ttl: "3600",
          authorization: vapidAuthorization(origin, publicKey),
        },
        body: new Uint8Array(body),
      });
      await res.body?.cancel().catch(() => undefined);
      return {
        delivered: res.status >= 200 && res.status < 300,
        // 404 and 410 mean the subscription is gone for good.
        gone: res.status === 404 || res.status === 410,
        status: `HTTP ${res.status}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    return {
      delivered: false, gone: false,
      status: (error instanceof Error ? error.message : "push failed").slice(0, 200),
    };
  }
}
