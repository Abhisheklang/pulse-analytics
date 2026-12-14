import { prisma } from "./db";
import { badRequest } from "./errors";
import { assertPublicUrl } from "./netguard";

// Checking whether the tracker actually made it onto a site, plus the
// Google Tag Manager version of the install snippet. The page fetch goes
// through the same outbound guard as uptime probes: public addresses
// only, redirects rechecked hop by hop, size and time capped. Only the
// findings are returned, never the page body.

export type SnippetFinding = {
  scriptFound: boolean;
  websiteIdMatches: boolean;
  otherWebsiteId: string | null;
  gtmFound: boolean;
};

export function detectSnippet(html: string, websiteId: string): SnippetFinding {
  const finding: SnippetFinding = {
    scriptFound: false,
    websiteIdMatches: false,
    otherWebsiteId: null,
    gtmFound: /googletagmanager\.com\/(gtm\.js|ns\.html)/i.test(html),
  };
  const tags = html.match(/<script\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const src = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1] || "";
    if (!/\/script\.js(\?|#|$)/i.test(src)) continue;
    finding.scriptFound = true;
    const id = tag.match(/\bdata-website-id\s*=\s*["']([^"']+)["']/i)?.[1] || null;
    if (id === websiteId) finding.websiteIdMatches = true;
    else if (id) finding.otherWebsiteId = id.slice(0, 64);
  }
  // Some setups inline the tag through a tag manager, so the id can show
  // up outside a script tag we can see. Count that as a match too.
  if (!finding.websiteIdMatches && html.includes(`data-website-id="${websiteId}"`)) {
    finding.scriptFound = true;
    finding.websiteIdMatches = true;
  }
  return finding;
}

const MAX_BODY_BYTES = 512 * 1024;

async function fetchPage(rawUrl: string) {
  let current = rawUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const checked = await assertPublicUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch(checked, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "Pulse install check", accept: "text/html" },
      });
    } finally {
      clearTimeout(timer);
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location && hop < 3) {
      await res.body?.cancel().catch(() => undefined);
      current = new URL(location, checked).toString();
      continue;
    }
    const contentType = res.headers.get("content-type") || "";
    if (contentType && !/text\/html|application\/xhtml/i.test(contentType)) {
      await res.body?.cancel().catch(() => undefined);
      return { status: res.status, finalUrl: checked.toString(), html: "", notHtml: true };
    }
    let html = "";
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let read = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        read += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (read >= MAX_BODY_BYTES) {
          await reader.cancel().catch(() => undefined);
          break;
        }
      }
      html += decoder.decode();
    }
    return { status: res.status, finalUrl: checked.toString(), html, notHtml: false };
  }
  throw badRequest("That address redirected too many times");
}

export async function verifyInstall(
  website: { id: string; domain: string | null },
  body: Record<string, unknown>,
) {
  const requested = body.url ? String(body.url).trim().slice(0, 500) : "";
  const target = requested
    || (website.domain ? `https://${website.domain.replace(/^https?:\/\//i, "").split("/")[0]}` : "");
  if (!target) {
    throw badRequest("Add the page address to check, this website has no domain saved");
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [eventsLastDay, lastEvent] = await Promise.all([
    prisma.websiteEvent.count({
      where: { websiteId: website.id, createdAt: { gte: dayAgo } },
    }),
    prisma.websiteEvent.findFirst({
      where: { websiteId: website.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, hostname: true },
    }),
  ]);

  let page: Awaited<ReturnType<typeof fetchPage>> | null = null;
  let fetchError: string | null = null;
  try {
    page = await fetchPage(target);
  } catch (error) {
    fetchError = error instanceof Error ? error.message.slice(0, 200) : "The page could not be fetched";
  }

  const finding = page && !page.notHtml
    ? detectSnippet(page.html, website.id)
    : { scriptFound: false, websiteIdMatches: false, otherWebsiteId: null, gtmFound: false };

  const verdict = fetchError || !page
    ? "fetch-failed"
    : page.notHtml
      ? "not-a-web-page"
      : finding.websiteIdMatches && eventsLastDay > 0
        ? "installed"
        : finding.websiteIdMatches
          ? "script-found-no-events"
          : finding.otherWebsiteId
            ? "wrong-website-id"
            : finding.gtmFound
              ? "gtm-found-check-tag"
              : "not-found";

  return {
    verdict,
    checkedUrl: page?.finalUrl || target,
    httpStatus: page?.status ?? null,
    fetchError,
    ...finding,
    eventsLastDay,
    lastEventAt: lastEvent?.createdAt.toISOString() ?? null,
    lastEventHostname: lastEvent?.hostname ?? null,
  };
}

// The snippet as a Google Tag Manager custom HTML tag. GTM loads tags
// after the page, so the tracker still works, it just starts a little
// later than a tag placed directly in the head.
export function gtmSnippet(origin: string, websiteId: string, options: { hashRouting?: boolean } = {}) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const hashAttr = options.hashRouting ? ' data-hash-routing="true"' : "";
  const tag = [
    "<!-- Pulse analytics, added through Google Tag Manager -->",
    `<script defer src="${cleanOrigin}/script.js" data-website-id="${websiteId}"${hashAttr}></script>`,
  ].join("\n");
  return {
    tag,
    steps: [
      "In Google Tag Manager, open Tags and choose New.",
      "Name it Pulse analytics, then pick Custom HTML as the tag type.",
      "Paste the tag text below into the HTML box.",
      "Set the trigger to All Pages, or Initialization - All Pages if you want it to start earlier.",
      "Save, then use Preview to visit your site once and check the tag fired.",
      "Publish the container. Pageviews should show in Pulse within a minute of a real visit.",
    ],
    notes: [
      "A tag loaded through GTM starts after GTM itself, so very short visits can be missed. Putting the plain snippet in your page head avoids that.",
      "If your site is a single page app that routes with the hash, keep data-hash-routing on the tag so each hash route counts as a pageview.",
    ],
  };
}
