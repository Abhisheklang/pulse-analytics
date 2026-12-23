// Web push unit checks: subscription validation, byte-safe payload
// truncation, RFC 8291 encryption round trip and VAPID key handling.
// Pure helpers only, no server or database needed.
// Usage: npx tsx tests/webpush-unit.ts
import {
  createDecipheriv, createECDH, hkdfSync, randomBytes,
} from "crypto";
import {
  encryptPushPayload, sendWebPush, truncateUtf8, validatePushSubscription,
  vapidPublicKey,
} from "../src/server/webpush";

// The https-only checks below run in production mode, not local sink mode.
process.env.PULSE_ALLOW_LOCAL_SINKS = "false";

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}
function throws(name: string, fn: () => unknown) {
  try { fn(); check(name, false, "did not throw"); }
  catch { check(name, true); }
}

// A real browser-shaped subscription: P-256 key pair plus 16 byte auth.
const ua = createECDH("prime256v1");
const uaPublic = ua.generateKeys();
const authSecret = randomBytes(16);
const good = {
  endpoint: "https://push.example.com/sub/abc",
  expirationTime: null,
  keys: {
    p256dh: uaPublic.toString("base64url"),
    auth: authSecret.toString("base64url"),
  },
  junk: "not stored",
};
const clean = validatePushSubscription(good);
check("valid subscription accepted", clean.endpoint === good.endpoint);
check("only the clean shape is kept", !("junk" in clean)
  && Object.keys(clean.keys).sort().join(",") === "auth,p256dh");

throws("missing endpoint refused", () => validatePushSubscription({ keys: good.keys }));
throws("http endpoint refused outside local sink mode", () => validatePushSubscription({
  ...good, endpoint: "http://push.example.com/sub/abc",
}));
throws("oversized endpoint refused", () => validatePushSubscription({
  ...good, endpoint: `https://push.example.com/${"a".repeat(2100)}`,
}));
throws("credential endpoint refused", () => validatePushSubscription({
  ...good, endpoint: "https://user:pass@push.example.com/sub/abc",
}));
throws("short p256dh refused", () => validatePushSubscription({
  ...good, keys: { ...good.keys, p256dh: "BExampleKey" },
}));
const offCurve = Buffer.from(uaPublic);
offCurve[10] ^= 1;
throws("off-curve p256dh refused", () => validatePushSubscription({
  ...good, keys: { ...good.keys, p256dh: offCurve.toString("base64url") },
}));
throws("oversized p256dh refused", () => validatePushSubscription({
  ...good, keys: { ...good.keys, p256dh: "A".repeat(200) },
}));
throws("short auth refused", () => validatePushSubscription({
  ...good, keys: { ...good.keys, auth: Buffer.from("short").toString("base64url") },
}));
throws("long auth refused", () => validatePushSubscription({
  ...good, keys: { ...good.keys, auth: randomBytes(32).toString("base64url") },
}));
throws("non base64url keys refused", () => validatePushSubscription({
  ...good, keys: { ...good.keys, auth: "not!base64!" },
}));

// Byte truncation: multibyte text is cut on a character boundary and
// never exceeds the byte budget.
const hindi = "नमस्ते दुनिया ".repeat(400);
const cut = truncateUtf8(hindi, 3000);
check("multibyte truncation stays in budget",
  Buffer.byteLength(cut, "utf8") <= 3000, String(Buffer.byteLength(cut, "utf8")));
check("multibyte truncation keeps whole characters",
  hindi.startsWith(cut) && !cut.includes("�"));
check("short text untouched", truncateUtf8("hello", 3000) === "hello");
const emoji = truncateUtf8("🚀".repeat(1000), 3000);
check("emoji truncation on boundary",
  Buffer.byteLength(emoji, "utf8") === 3000 && emoji.length === 1500);

// Encryption round trip: decrypt the aes128gcm record the way a
// browser would and get the exact payload back.
function decrypt(record: Buffer): string {
  const salt = record.subarray(0, 16);
  const keyLength = record[20];
  const asPublic = record.subarray(21, 21 + keyLength);
  const encrypted = record.subarray(21 + keyLength);
  const shared = ua.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync(
    "sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync(
    "sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
  const plain = Buffer.concat([
    decipher.update(encrypted.subarray(0, encrypted.length - 16)),
    decipher.final(),
  ]);
  if (plain[plain.length - 1] !== 2) throw new Error("bad padding delimiter");
  return plain.subarray(0, plain.length - 1).toString("utf8");
}
const payload = JSON.stringify({ title: "Signup watch", body: "signup happened" });
check("encrypted payload decrypts to the original",
  decrypt(encryptPushPayload(clean, payload)) === payload);
const bigPayload = JSON.stringify({ title: "T", body: hindi });
const bigRecord = encryptPushPayload(clean, bigPayload);
check("oversized multibyte payload record fits one push record",
  bigRecord.length <= 4096, String(bigRecord.length));
check("oversized payload decrypts within byte budget",
  Buffer.byteLength(decrypt(bigRecord), "utf8") <= 3000);

// VAPID key handling: unset, malformed and valid configurations.
const savedPublic = process.env.PULSE_VAPID_PUBLIC_KEY;
const savedPrivate = process.env.PULSE_VAPID_PRIVATE_KEY;
delete process.env.PULSE_VAPID_PUBLIC_KEY;
delete process.env.PULSE_VAPID_PRIVATE_KEY;
check("no VAPID keys means not configured", vapidPublicKey() === null);
const vapid = createECDH("prime256v1");
const vapidPublic = vapid.generateKeys();
process.env.PULSE_VAPID_PUBLIC_KEY = vapidPublic.toString("base64url");
process.env.PULSE_VAPID_PRIVATE_KEY = "not-a-key";
check("malformed private key means not configured", vapidPublicKey() === null);
process.env.PULSE_VAPID_PRIVATE_KEY = Buffer.concat([
  Buffer.alloc(32), vapid.getPrivateKey(),
]).subarray(-32).toString("base64url");
check("valid VAPID pair returns the public key",
  vapidPublicKey() === vapidPublic.toString("base64url"));
// The outbound address guard still refuses private push endpoints
// outside local sink mode; the subscription is kept, not deleted,
// because the refusal is about this server's network, not the device.
void (async () => {
const refused = await sendWebPush(
  { ...good, endpoint: "https://127.0.0.1:9/push" }, payload,
);
check("private push endpoint refused by the address guard",
  refused.delivered === false && refused.gone === false
    && refused.status.includes("refused"),
  JSON.stringify(refused));
const invalidStored = await sendWebPush(
  { endpoint: "https://push.example.com/x", keys: { p256dh: "bad", auth: "bad" } },
  payload,
);
check("invalid stored subscription marked gone",
  invalidStored.delivered === false && invalidStored.gone === true,
  JSON.stringify(invalidStored));
  if (savedPublic === undefined) delete process.env.PULSE_VAPID_PUBLIC_KEY;
  else process.env.PULSE_VAPID_PUBLIC_KEY = savedPublic;
  if (savedPrivate === undefined) delete process.env.PULSE_VAPID_PRIVATE_KEY;
  else process.env.PULSE_VAPID_PRIVATE_KEY = savedPrivate;
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log(`Failures: ${failures.join("; ")}`);
    process.exit(1);
  }
})();
