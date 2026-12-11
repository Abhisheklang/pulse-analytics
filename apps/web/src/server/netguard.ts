import { lookup } from "dns/promises";
import net from "net";
import { badRequest } from "./errors";

// Outbound address guard shared by delivery channels, uptime probes and
// warehouse uploads. Only http and https, no credentials in the URL, and
// private or reserved addresses are refused unless the operator sets
// PULSE_ALLOW_LOCAL_SINKS=true for local testing.

export function assertUrlShape(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { throw badRequest("That URL does not look right"); }
  if (!["http:", "https:"].includes(url.protocol)) throw badRequest("Only http and https URLs can be used");
  if (url.username || url.password) throw badRequest("URLs with embedded credentials are not accepted");
  return url;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 169 && b === 254)
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 192 && b === 0 && c === 0)
      || (a === 192 && b === 0 && c === 2)
      || (a === 198 && (b === 18 || b === 19))
      || (a === 198 && b === 51 && c === 100)
      || (a === 203 && b === 0 && c === 113)
      || a >= 224;
  }
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  // IPv4-mapped IPv6, in dotted or hex form (::ffff:127.0.0.1 and
  // ::ffff:7f00:1 name the same address).
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  if (lower === "::" || lower === "::1") return true;
  const first = parseInt(lower.split(":")[0] || "0", 16);
  return (first & 0xffc0) === 0xfe80 // link-local fe80::/10
    || (first & 0xfe00) === 0xfc00 // unique-local fc00::/7
    || (first & 0xff00) === 0xff00 // multicast
    || lower.startsWith("2001:db8:") || lower === "2001:db8::";
}

// Resolves the host and refuses private targets. This is a guard, not a
// proof: a hostname could still rebind between check and request, so
// redirects are followed manually with the same check each hop.
export async function assertPublicUrl(raw: string) {
  const url = assertUrlShape(raw);
  if (process.env.PULSE_ALLOW_LOCAL_SINKS === "true") return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("That address points inside this network and was refused");
  }
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new Error("That address points inside this network and was refused");
  }
  return url;
}

