import { PrismaClient } from "@prisma/client";
import { createCipheriv, createHash, randomBytes, scryptSync } from "crypto";

const prisma = new PrismaClient();

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex")}`;
}

function uuidFrom(seed: string) {
  const hash = createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

let state = 42;
function rand() {
  state |= 0; state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function pick<T>(items: T[]): T { return items[Math.floor(rand() * items.length)]; }
function weighted<T>(items: [T, number][]): T {
  const total = items.reduce((a, [, w]) => a + w, 0);
  let roll = rand() * total;
  for (const [item, weight] of items) { roll -= weight; if (roll <= 0) return item; }
  return items[0][0];
}

const SITES = [
  {
    key: "store", name: "Northwind Store", domain: "shop.example.com", scale: 1,
    paths: ["/", "/products", "/products/trail-shoes", "/products/rain-jacket", "/cart", "/checkout", "/about", "/sale"],
    events: ["add-to-cart", "checkout-started", "purchase", "newsletter-signup"],
  },
  {
    key: "blog", name: "Field Notes", domain: "blog.example.com", scale: 0.55,
    paths: ["/", "/posts/morning-routines", "/posts/small-gardens", "/posts/travel-light", "/about", "/archive"],
    events: ["newsletter-signup", "share-click"],
  },
  {
    key: "docs", name: "Pulse Docs", domain: "docs.example.com", scale: 0.35,
    paths: ["/", "/getting-started", "/install", "/tracker", "/api", "/faq"],
    events: ["copy-snippet", "search"],
  },
];

const COUNTRIES: [string, number][] = [["IN", 34], ["US", 24], ["GB", 10], ["DE", 8], ["CA", 6], ["AU", 5], ["FR", 4], ["BR", 4], ["JP", 3], ["NL", 2]];
const BROWSERS: [string, number][] = [["Chrome", 62], ["Safari", 18], ["Firefox", 9], ["Edge", 8], ["Opera", 3]];
const DEVICES: [string, number][] = [["desktop", 58], ["mobile", 38], ["tablet", 4]];
const PLACES: Record<string, [string, string][]> = {
  IN: [["Maharashtra", "Mumbai"], ["Delhi", "New Delhi"], ["Karnataka", "Bengaluru"], ["Tamil Nadu", "Chennai"]],
  US: [["California", "San Francisco"], ["New York", "New York"], ["Texas", "Austin"], ["Washington", "Seattle"]],
  GB: [["England", "London"], ["Scotland", "Edinburgh"]],
  DE: [["Bavaria", "Munich"], ["Berlin", "Berlin"]],
  CA: [["Ontario", "Toronto"], ["British Columbia", "Vancouver"]],
  AU: [["New South Wales", "Sydney"], ["Victoria", "Melbourne"]],
  FR: [["Ile-de-France", "Paris"]],
  BR: [["Sao Paulo", "Sao Paulo"]],
  JP: [["Kanto", "Tokyo"]],
  NL: [["North Holland", "Amsterdam"]],
};
const CAMPAIGNS = [
  { source: "newsletter", medium: "email", campaign: "spring", term: null, content: "hero" },
  { source: "newsletter", medium: "email", campaign: "trail-guide", term: null, content: "footer" },
  { source: "google", medium: "cpc", campaign: "trail-shoes", term: "trail shoes", content: "ad-a" },
  { source: "google", medium: "cpc", campaign: "rain-gear", term: "rain jacket", content: "ad-b" },
  { source: "instagram", medium: "social", campaign: "spring", term: null, content: "reel" },
  { source: "partner-blog", medium: "referral", campaign: "gear-roundup", term: null, content: "review" },
] as { source: string; medium: string; campaign: string; term: string | null; content: string }[];
const REFERRERS: [(string | null), number][] = [[null, 42], ["google.com", 26], ["github.com", 9], ["x.com", 7], ["news.ycombinator.com", 6], ["duckduckgo.com", 5], ["bing.com", 5]];

// Seeded accounts never carry a known password. Each new account gets a
// generated password, printed once in the seed output, and must change
// it at first sign-in. An operator can pin a password for automation
// with PULSE_SEED_<USERNAME>_PASSWORD; that value is theirs, not a
// published default. Re-running the seed does not reset passwords of
// accounts that already exist.
const generatedCredentials: string[] = [];

function seedPassword(username: string) {
  const pinned = process.env[`PULSE_SEED_${username.toUpperCase()}_PASSWORD`];
  if (pinned) return pinned;
  const generated = randomBytes(18).toString("base64url");
  generatedCredentials.push(`${username}: ${generated}`);
  return generated;
}

async function seededUser(
  username: string,
  create: { role: string; displayName: string },
  update: Record<string, unknown> = {},
) {
  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) {
    return prisma.user.update({
      where: { username },
      data: { ...update, deletedAt: null },
    });
  }
  return prisma.user.create({
    data: {
      username, passwordHash: hashPassword(seedPassword(username)),
      role: create.role, displayName: create.displayName,
      passwordChangeRequired: true,
    },
  });
}

async function main() {
  // Entrypoint seeding runs with PULSE_SEED_IF_EMPTY=1: once any account
  // exists the seed is a no-op, so restarts never reset demo data or
  // credentials. A manual seed run still refreshes the demo dataset.
  if (process.env.PULSE_SEED_IF_EMPTY === "1") {
    const existingUsers = await prisma.user.count();
    if (existingUsers > 0) {
      console.log("Seed skipped: accounts already exist.");
      return;
    }
  }
  const admin = await seededUser("admin", { role: "admin", displayName: "Admin" });
  const demo = await seededUser("demo", { role: "user", displayName: "Demo" });
  await prisma.pulseOnboarding.upsert({
    where: { userId: admin.id }, create: { userId: admin.id }, update: {},
  });
  await prisma.appSetting.upsert({
    where: { key: "seededAt" }, create: { key: "seededAt", value: new Date().toISOString() },
    update: { value: new Date().toISOString() },
  });

  const now = Date.now();
  for (const site of SITES) {
    const websiteId = uuidFrom(`website:${site.key}`);
    await prisma.website.upsert({
      where: { id: websiteId },
      create: { id: websiteId, name: site.name, domain: site.domain, userId: demo.id, createdBy: demo.id },
      update: { name: site.name, domain: site.domain, userId: demo.id, deletedAt: null, resetAt: null },
    });
    await prisma.segment.deleteMany({ where: { websiteId } });
    await prisma.report.deleteMany({ where: { websiteId } });
    await prisma.annotation.deleteMany({ where: { websiteId } });
    await prisma.websiteEvent.deleteMany({ where: { websiteId } });
    await prisma.session.deleteMany({ where: { websiteId } });

    const sessions: Record<string, unknown>[] = [];
    const events: Record<string, unknown>[] = [];
    const eventData: Record<string, unknown>[] = [];
    const revenues: Record<string, unknown>[] = [];
    const sessionData: Record<string, unknown>[] = [];
    const sessionCount = Math.round(260 * site.scale);

    for (let i = 0; i < sessionCount; i++) {
      const sessionId = uuidFrom(`session:${site.key}:${i}`);
      const device = weighted(DEVICES);
      const country = weighted(COUNTRIES);
      const place = pick(PLACES[country] || [["", ""]]);
      sessions.push({
        id: sessionId, websiteId,
        browser: weighted(BROWSERS),
        os: device === "mobile" ? pick(["Android", "iOS"]) : pick(["Windows", "macOS", "Linux"]),
        device,
        screen: device === "mobile" ? "390x844" : pick(["1440x900", "1920x1080", "1366x768"]),
        language: pick(["en", "en", "en", "hi", "de", "fr"]),
        country, region: place[0] || null, city: place[1] || null,
        distinctId: rand() < 0.12 ? `user-${Math.floor(rand() * 500)}` : null,
        createdAt: new Date(now - 60 * 86400000),
      });
      if (rand() < 0.55) {
        const plan = weighted([["starter", 5], ["growth", 3], ["team", 2]] as [string, number][]);
        sessionData.push(
          { id: uuidFrom(`sdata:${sessionId}:plan`), websiteId, sessionId, dataKey: "plan", stringValue: plan, dataType: 1 },
          { id: uuidFrom(`sdata:${sessionId}:seats`), websiteId, sessionId, dataKey: "seats", numberValue: 1 + Math.floor(rand() * 40), dataType: 2 },
          { id: uuidFrom(`sdata:${sessionId}:beta`), websiteId, sessionId, dataKey: "beta", stringValue: rand() < 0.3 ? "true" : "false", dataType: 3 },
          { id: uuidFrom(`sdata:${sessionId}:joined`), websiteId, sessionId, dataKey: "joined", dateValue: new Date(now - Math.floor(rand() * 300) * 86400000), dataType: 4 },
          { id: uuidFrom(`sdata:${sessionId}:interests`), websiteId, sessionId, dataKey: "interests", stringValue: JSON.stringify([pick(["trail", "road", "winter", "sale"]), pick(["shoes", "jackets", "gear"])]), dataType: 5 },
        );
      }
      const visitCount = 1 + Math.floor(rand() * 3);
      for (let v = 0; v < visitCount; v++) {
        const visitId = uuidFrom(`visit:${site.key}:${i}:${v}`);
        const recent = i < 6 && v === 0;
        const dayOffset = recent ? 0 : Math.floor(Math.pow(rand(), 0.85) * 60);
        const base = recent
          ? now - Math.floor(rand() * 18) * 60000
          : now - dayOffset * 86400000 - Math.floor(rand() * 12 + 7) * 3600000;
        const referrer = weighted(REFERRERS);
        const pageCount = 1 + Math.floor(rand() * rand() * 6);
        for (let p = 0; p < pageCount; p++) {
          const path = p === 0 ? weighted(site.paths.map((x, idx) => [x, idx === 0 ? 5 : 2] as [string, number])) : pick(site.paths);
          const campaign = p === 0 && rand() < 0.22 ? pick(CAMPAIGNS) : null;
          const at = base + p * (45000 + Math.floor(rand() * 180000));
          events.push({
            id: uuidFrom(`event:${site.key}:${i}:${v}:${p}`),
            websiteId, sessionId, visitId,
            urlPath: path,
            urlQuery: campaign ? `utm_source=${campaign.source}&utm_medium=${campaign.medium}&utm_campaign=${campaign.campaign}` : null,
            utmSource: campaign ? campaign.source : null,
            utmMedium: campaign ? campaign.medium : null,
            utmCampaign: campaign ? campaign.campaign : null,
            utmTerm: campaign ? campaign.term : null,
            utmContent: campaign ? campaign.content : null,
            referrerDomain: p === 0 ? referrer : null,
            referrerPath: p === 0 && referrer ? "/" : null,
            pageTitle: `${site.name} ${path === "/" ? "Home" : path}`,
            eventType: 1, hostname: site.domain, tag: rand() < 0.1 ? "campaign-landing" : null,
            createdAt: new Date(at),
          });
          if (rand() < 0.7) {
            const slow = path.includes("checkout") || path.includes("products") ? 1.35 : 1;
            const mobile = device === "mobile" ? 1.3 : 1;
            events.push({
              id: uuidFrom(`perf:${site.key}:${i}:${v}:${p}`),
              websiteId, sessionId, visitId, urlPath: path, eventType: 5,
              hostname: site.domain,
              lcp: Math.round((700 + rand() * 1900) * slow * mobile),
              inp: Math.round(50 + rand() * 230 * mobile),
              cls: Math.round(rand() * 0.19 * 1000) / 1000,
              fcp: Math.round((400 + rand() * 1200) * slow * mobile),
              ttfb: Math.round(100 + rand() * 650),
              createdAt: new Date(at + 1200),
            });
          }
        }
        if (rand() < 0.4) {
          const eventName = pick(site.events);
          const eventId = uuidFrom(`custom:${site.key}:${i}:${v}`);
          const at = new Date(base + pageCount * 90000);
          events.push({
            id: eventId, websiteId, sessionId, visitId,
            urlPath: pick(site.paths), eventType: 2, eventName,
            hostname: site.domain, createdAt: at,
          });
          const prop = (key: string, fields: Record<string, unknown>) => eventData.push({
            id: uuidFrom(`data:${eventId}:${key}`), websiteId, websiteEventId: eventId,
            dataKey: key, createdAt: at, ...fields,
          });
          if (eventName === "purchase") {
            const amount = Math.round((19 + rand() * 140) * 100) / 100;
            const currency = weighted([["USD", 7], ["EUR", 2], ["GBP", 1]] as [string, number][]);
            prop("revenue", { numberValue: amount, dataType: 2 });
            prop("currency", { stringValue: currency, dataType: 1 });
            prop("quantity", { numberValue: 1 + Math.floor(rand() * 3), dataType: 2 });
            prop("product", { stringValue: pick(["trail-shoes", "rain-jacket", "day-pack", "wool-socks"]), dataType: 1 });
            revenues.push({
              id: uuidFrom(`revenue:${eventId}`), websiteId, sessionId, eventId,
              eventName, currency, revenue: amount, createdAt: at,
            });
          } else if (eventName === "add-to-cart") {
            prop("product", { stringValue: pick(["trail-shoes", "rain-jacket", "day-pack", "wool-socks"]), dataType: 1 });
            prop("price", { numberValue: Math.round((15 + rand() * 120) * 100) / 100, dataType: 2 });
          } else if (eventName === "search") {
            prop("query", { stringValue: pick(["shoes", "jacket", "install", "pricing", "tracker"]), dataType: 1 });
            prop("results", { numberValue: Math.floor(rand() * 40), dataType: 2 });
          } else if (eventName === "share-click") {
            prop("network", { stringValue: pick(["x", "facebook", "linkedin", "email"]), dataType: 1 });
          } else if (eventName === "copy-snippet") {
            prop("location", { stringValue: pick(["getting-started", "install", "tracker"]), dataType: 1 });
          } else {
            prop("plan", { stringValue: pick(["starter", "growth", "team"]), dataType: 1 });
            prop("source", { stringValue: pick(["footer", "pricing", "blog", "checkout"]), dataType: 1 });
          }
        }
      }
    }

    if (site.key === "store") {
      // Ordered shopping journeys with natural drop-off, plus return visits
      // in later weeks, so funnels, journeys and retention have real shape.
      const journeyPaths: string[][] = [
        ["/", "/products", "/products/trail-shoes", "/cart", "/checkout"],
        ["/", "/products", "/products/rain-jacket", "/cart", "/checkout"],
        ["/", "/sale", "/products", "/cart"],
        ["/", "/products", "/products/trail-shoes"],
        ["/", "/about"],
        ["/products", "/products/trail-shoes", "/cart", "/checkout"],
      ];
      for (let j = 0; j < 90; j++) {
        const sessionId = uuidFrom(`journey-session:${j}`);
        const device = weighted(DEVICES);
        const country = weighted(COUNTRIES);
        const place = pick(PLACES[country] || [["", ""]]);
        sessions.push({
          id: sessionId, websiteId, browser: weighted(BROWSERS),
          os: device === "mobile" ? pick(["Android", "iOS"]) : pick(["Windows", "macOS", "Linux"]),
          device, screen: device === "mobile" ? "390x844" : "1440x900",
          language: "en", country, region: place[0] || null, city: place[1] || null,
          distinctId: j % 3 === 0 ? `shopper-${j}` : null,
          createdAt: new Date(now - 56 * 86400000),
        });
        const path = journeyPaths[j % journeyPaths.length];
        const depth = 2 + Math.floor(rand() * (path.length - 1));
        const visits = j % 4 === 0 ? 3 : j % 2 === 0 ? 2 : 1;
        for (let v = 0; v < visits; v++) {
          const visitId = uuidFrom(`journey-visit:${j}:${v}`);
          const firstDay = 7 + (visits - 1) * 14 + Math.floor(rand() * 5);
          const base = now - (firstDay - v * 14) * 86400000
            - Math.floor(rand() * 10 + 8) * 3600000;
          const campaign = v === 0 && j % 3 === 0 ? CAMPAIGNS[j % CAMPAIGNS.length] : null;
          const steps = v === 0 ? path.slice(0, depth) : path.slice(0, Math.min(path.length, depth + 1));
          steps.forEach((stepPath, p) => {
            const at = base + p * 120000;
            events.push({
              id: uuidFrom(`journey-event:${j}:${v}:${p}`),
              websiteId, sessionId, visitId, urlPath: stepPath, eventType: 1,
              hostname: site.domain, pageTitle: `${site.name} ${stepPath}`,
              referrerDomain: p === 0 && v === 0 ? weighted(REFERRERS) : null,
              utmSource: p === 0 && campaign ? campaign.source : null,
              utmMedium: p === 0 && campaign ? campaign.medium : null,
              utmCampaign: p === 0 && campaign ? campaign.campaign : null,
              utmTerm: p === 0 && campaign ? campaign.term : null,
              utmContent: p === 0 && campaign ? campaign.content : null,
              createdAt: new Date(at),
            });
            events.push({
              id: uuidFrom(`journey-perf:${j}:${v}:${p}`),
              websiteId, sessionId, visitId, urlPath: stepPath, eventType: 5,
              hostname: site.domain,
              lcp: Math.round(800 + rand() * 1700), inp: Math.round(60 + rand() * 200),
              cls: Math.round(rand() * 0.16 * 1000) / 1000,
              fcp: Math.round(500 + rand() * 1000), ttfb: Math.round(120 + rand() * 550),
              createdAt: new Date(at + 1000),
            });
          });
          const last = steps[steps.length - 1];
          if (last === "/checkout" && rand() < 0.75) {
            const eventId = uuidFrom(`journey-purchase:${j}:${v}`);
            const at = new Date(base + steps.length * 120000);
            const amount = Math.round((35 + rand() * 120) * 100) / 100;
            events.push({
              id: eventId, websiteId, sessionId, visitId, urlPath: "/checkout",
              eventType: 2, eventName: "purchase", hostname: site.domain, createdAt: at,
            });
            eventData.push(
              { id: uuidFrom(`jdata:${eventId}:revenue`), websiteId, websiteEventId: eventId, dataKey: "revenue", numberValue: amount, dataType: 2, createdAt: at },
              { id: uuidFrom(`jdata:${eventId}:currency`), websiteId, websiteEventId: eventId, dataKey: "currency", stringValue: "USD", dataType: 1, createdAt: at },
              { id: uuidFrom(`jdata:${eventId}:product`), websiteId, websiteEventId: eventId, dataKey: "product", stringValue: pick(["trail-shoes", "rain-jacket", "day-pack"]), dataType: 1, createdAt: at },
            );
            revenues.push({
              id: uuidFrom(`journey-revenue:${eventId}`), websiteId, sessionId, eventId,
              eventName: "purchase", currency: "USD", revenue: amount, createdAt: at,
            });
          } else if (steps.includes("/cart")) {
            const eventId = uuidFrom(`journey-cart:${j}:${v}`);
            const at = new Date(base + steps.length * 120000);
            events.push({
              id: eventId, websiteId, sessionId, visitId, urlPath: "/cart",
              eventType: 2, eventName: "add-to-cart", hostname: site.domain, createdAt: at,
            });
            eventData.push({
              id: uuidFrom(`jdata:${eventId}:product`), websiteId, websiteEventId: eventId,
              dataKey: "product", stringValue: "trail-shoes", dataType: 1, createdAt: at,
            });
          }
        }
      }
    }

    const chunk = async (rows: Record<string, unknown>[], create: (data: never[]) => Promise<unknown>) => {
      for (let i = 0; i < rows.length; i += 500) await create(rows.slice(i, i + 500) as never[]);
    };
    await chunk(sessions, (data) => prisma.session.createMany({ data }));
    await chunk(events, (data) => prisma.websiteEvent.createMany({ data }));
    await chunk(eventData, (data) => prisma.eventData.createMany({ data }));
    await chunk(revenues, (data) => prisma.revenue.createMany({ data }));
    await chunk(sessionData, (data) => prisma.sessionData.createMany({ data }));
    if (site.key === "store") {
      await prisma.segment.createMany({
        data: [
          {
            id: uuidFrom("segment:mobile-india"), websiteId, type: "segment", name: "Mobile visitors in India",
            parameters: {
              filters: [
                { field: "device", operator: "eq", value: "mobile" },
                { field: "country", operator: "eq", value: "IN" },
              ],
              propertyFilters: [], match: "all",
            },
          },
          {
            id: uuidFrom("segment:team-plan"), websiteId, type: "segment", name: "Team plan accounts",
            parameters: {
              filters: [],
              propertyFilters: [{ scope: "session", key: "plan", operator: "eq", value: "team" }],
              match: "all",
            },
          },
          {
            id: uuidFrom("cohort:purchasers"), websiteId, type: "cohort", name: "Purchasers, last 90 days",
            parameters: { filters: [], propertyFilters: [], match: "all", action: { type: "event", value: "purchase" }, rangeDays: 90 },
          },
          {
            id: uuidFrom("cohort:checkout"), websiteId, type: "cohort", name: "Reached checkout",
            parameters: { filters: [], propertyFilters: [], match: "all", action: { type: "page", value: "/checkout" }, rangeDays: 0 },
          },
        ],
      });
    }
    if (site.key === "store") {
      await prisma.report.createMany({
        data: [
          {
            id: uuidFrom("goal:purchase"), websiteId, userId: demo.id, type: "goal",
            name: "Completed purchase",
            description: "Visitors who finish checkout and trigger a purchase.",
            parameters: { actionType: "event", value: "purchase", valueAmount: 49, currency: "USD" },
          },
          {
            id: uuidFrom("goal:checkout"), websiteId, userId: demo.id, type: "goal",
            name: "Reached checkout",
            description: "Visitors who open the checkout page.",
            parameters: { actionType: "page", value: "/checkout" },
          },
          {
            id: uuidFrom("goal:newsletter"), websiteId, userId: demo.id, type: "goal",
            name: "Newsletter signup",
            parameters: { actionType: "event", value: "newsletter-signup", valueAmount: 5, currency: "USD" },
          },
          {
            id: uuidFrom("funnel:checkout"), websiteId, userId: demo.id, type: "funnel",
            name: "Store checkout funnel",
            description: "From the home page through to a completed purchase.",
            parameters: {
              windowDays: 30,
              steps: [
                { type: "page", value: "/" },
                { type: "page", value: "/products" },
                { type: "page", value: "/cart" },
                { type: "page", value: "/checkout" },
                { type: "event", value: "purchase" },
              ],
            },
          },
          {
            id: uuidFrom("funnel:product"), websiteId, userId: demo.id, type: "funnel",
            name: "Trail shoes to cart",
            parameters: {
              windowDays: 14,
              steps: [
                { type: "page", value: "/products/trail-shoes" },
                { type: "event", value: "add-to-cart" },
                { type: "page", value: "/checkout" },
              ],
            },
          },
        ],
      });
      await prisma.annotation.createMany({
        data: [
          {
            id: uuidFrom("annotation:sale"), websiteId, userId: demo.id,
            date: new Date(now - 21 * 86400000), allDay: true,
            note: "Spring sale page went live",
          },
          {
            id: uuidFrom("annotation:newsletter"), websiteId, userId: demo.id,
            date: new Date(now - 12 * 86400000), allDay: true,
            note: "Newsletter sent to subscribers",
          },
          {
            id: uuidFrom("annotation:checkout"), websiteId, userId: demo.id,
            date: new Date(now - 5 * 86400000), allDay: true,
            note: "Checkout page copy updated",
          },
        ],
      });
    }
    console.log(`${site.name}: ${sessions.length} sessions, ${events.length} events`);
  }

  // Teams, links, pixels, boards, shares and the personal dashboard.
  const extraUsers: Record<string, { id: string }> = {};
  for (const person of [
    { username: "maya", displayName: "Maya" },
    { username: "arjun", displayName: "Arjun" },
    { username: "sara", displayName: "Sara" },
  ]) {
    extraUsers[person.username] = await seededUser(
      person.username,
      { role: "user", displayName: person.displayName },
      { displayName: person.displayName },
    );
  }
  const teamId = uuidFrom("team:northwind");
  const existingTeam = await prisma.team.findUnique({ where: { id: teamId } });
  if (!existingTeam) {
    const accessCode = randomBytes(12).toString("base64url");
    generatedCredentials.push(`northwind team access code: ${accessCode}`);
    await prisma.team.create({
      data: { id: teamId, name: "Northwind Team", accessCode },
    });
  } else {
    await prisma.team.update({
      where: { id: teamId },
      data: { name: "Northwind Team", deletedAt: null },
    });
  }
  await prisma.teamUser.deleteMany({ where: { teamId } });
  await prisma.teamUser.createMany({
    data: [
      { teamId, userId: demo.id, role: "team-owner" },
      { teamId, userId: extraUsers.maya.id, role: "team-manager" },
      { teamId, userId: extraUsers.arjun.id, role: "team-member" },
      { teamId, userId: extraUsers.sara.id, role: "team-view-only" },
    ],
  });
  // Field Notes belongs to the team, so every member can see it and the
  // view-only member can look without changing anything.
  await prisma.website.update({
    where: { id: uuidFrom("website:blog") },
    data: { userId: null, teamId },
  });

  const linkDefs = [
    { key: "spring-sale", name: "Spring sale", url: "https://shop.example.com/sale", slug: "spring-sale", team: false, scale: 1 },
    { key: "newsletter", name: "Newsletter signup", url: "https://blog.example.com/subscribe", slug: "newsletter-signup", team: true, scale: 0.6 },
    { key: "partner", name: "Partner guide", url: "https://docs.example.com/getting-started", slug: "partner-guide", team: false, scale: 0.35 },
  ];
  const pixelDefs = [
    { key: "newsletter-open", name: "Newsletter open", slug: "newsletter-open", team: false, scale: 0.8 },
    { key: "partner-banner", name: "Partner banner", slug: "partner-banner", team: true, scale: 0.45 },
  ];
  const trackedSessions: Record<string, unknown>[] = [];
  const trackedEvents: Record<string, unknown>[] = [];
  const seedTracked = (
    kind: "link" | "pixel", entityId: string, scale: number,
  ) => {
    const count = Math.round(150 * scale);
    for (let i = 0; i < count; i++) {
      const sessionId = uuidFrom(`tracked-session:${kind}:${entityId}:${i}`);
      const device = weighted(DEVICES);
      const country = weighted(COUNTRIES);
      const place = pick(PLACES[country] || [["", ""]]);
      trackedSessions.push({
        id: sessionId, websiteId: null,
        linkId: kind === "link" ? entityId : null,
        pixelId: kind === "pixel" ? entityId : null,
        browser: weighted(BROWSERS),
        os: device === "mobile" ? pick(["Android", "iOS"]) : pick(["Windows", "macOS", "Linux"]),
        device, screen: device === "mobile" ? "390x844" : "1440x900",
        language: pick(["en", "en", "hi", "de"]),
        country, region: place[0] || null, city: place[1] || null,
        createdAt: new Date(now - 45 * 86400000),
      });
      const visits = 1 + Math.floor(rand() * 2);
      for (let v = 0; v < visits; v++) {
        const dayOffset = Math.floor(Math.pow(rand(), 0.8) * 45);
        const campaign = rand() < 0.3 ? pick(CAMPAIGNS) : null;
        trackedEvents.push({
          id: uuidFrom(`tracked-event:${kind}:${entityId}:${i}:${v}`),
          websiteId: null,
          linkId: kind === "link" ? entityId : null,
          pixelId: kind === "pixel" ? entityId : null,
          sessionId,
          visitId: uuidFrom(`tracked-visit:${kind}:${entityId}:${i}:${v}`),
          urlPath: kind === "link" ? "/q/" : "/p/",
          utmSource: campaign ? campaign.source : null,
          utmMedium: campaign ? campaign.medium : null,
          utmCampaign: campaign ? campaign.campaign : null,
          referrerDomain: weighted(REFERRERS),
          eventType: kind === "link" ? 3 : 4,
          createdAt: new Date(now - dayOffset * 86400000 - Math.floor(rand() * 12 + 7) * 3600000),
        });
      }
    }
  };

  const linkIds: Record<string, string> = {};
  for (const def of linkDefs) {
    const id = uuidFrom(`link:${def.key}`);
    linkIds[def.key] = id;
    await prisma.websiteEvent.deleteMany({ where: { linkId: id } });
    await prisma.session.deleteMany({ where: { linkId: id } });
    await prisma.link.upsert({
      where: { id },
      create: {
        id, name: def.name, url: def.url, slug: def.slug,
        userId: def.team ? null : demo.id, teamId: def.team ? teamId : null,
        createdBy: demo.id,
      },
      update: {
        name: def.name, url: def.url, slug: def.slug, deletedAt: null,
        userId: def.team ? null : demo.id, teamId: def.team ? teamId : null,
      },
    });
    seedTracked("link", id, def.scale);
  }
  const pixelIds: Record<string, string> = {};
  for (const def of pixelDefs) {
    const id = uuidFrom(`pixel:${def.key}`);
    pixelIds[def.key] = id;
    await prisma.websiteEvent.deleteMany({ where: { pixelId: id } });
    await prisma.session.deleteMany({ where: { pixelId: id } });
    await prisma.pixel.upsert({
      where: { id },
      create: {
        id, name: def.name, slug: def.slug,
        userId: def.team ? null : demo.id, teamId: def.team ? teamId : null,
        createdBy: demo.id,
      },
      update: {
        name: def.name, slug: def.slug, deletedAt: null,
        userId: def.team ? null : demo.id, teamId: def.team ? teamId : null,
      },
    });
    seedTracked("pixel", id, def.scale);
  }
  const chunkTracked = async (rows: Record<string, unknown>[], create: (data: never[]) => Promise<unknown>) => {
    for (let i = 0; i < rows.length; i += 500) await create(rows.slice(i, i + 500) as never[]);
  };
  await chunkTracked(trackedSessions, (data) => prisma.session.createMany({ data }));
  await chunkTracked(trackedEvents, (data) => prisma.websiteEvent.createMany({ data }));

  const storeId = uuidFrom("website:store");
  const blogId = uuidFrom("website:blog");
  const docsId = uuidFrom("website:docs");
  const widget = (
    id: string, type: string, title: string,
    entityType?: string, entityId?: string, extra: Record<string, unknown> = {},
  ) => ({ id, width: 6, widget: { type, title, entityType, entityId, ...extra } });
  const boardDefs = [
    {
      key: "store-overview", name: "Store overview", type: "website", team: false,
      description: "Headline store traffic and the pages that carry it.",
      parameters: { rows: [
        { id: "r1", columns: [widget("c1", "website-metrics", "Northwind Store", "website", storeId)] },
        { id: "r2", columns: [
          widget("c2", "traffic-chart", "Traffic", "website", storeId),
          widget("c3", "dimension-table", "Top pages", "website", storeId, { dimension: "path" }),
        ] },
        { id: "r3", columns: [
          widget("c4", "revenue", "Revenue", "website", storeId),
          widget("c5", "goal-progress", "Goals", "website", storeId),
        ] },
      ] },
    },
    {
      key: "growth", name: "Growth board", type: "mixed", team: false,
      description: "Campaign links, email opens and store traffic in one place.",
      parameters: { rows: [
        { id: "r1", columns: [
          widget("c1", "link-metrics", "Spring sale link", "link", linkIds["spring-sale"]),
          widget("c2", "pixel-metrics", "Newsletter opens", "pixel", pixelIds["newsletter-open"]),
        ] },
        { id: "r2", columns: [
          widget("c3", "traffic-chart", "Store traffic", "website", storeId),
          widget("c4", "text", "Notes", undefined, undefined, {
            text: "Spring campaign runs until the end of the month. Watch the sale link and newsletter opens together.",
          }),
        ] },
        { id: "r3", columns: [
          widget("c5", "utm", "Campaigns", "website", storeId),
          widget("c6", "world-map", "Countries", "website", storeId),
        ] },
      ] },
    },
    {
      key: "team-traffic", name: "Team traffic", type: "mixed", team: true,
      description: "Shared view for the Northwind team.",
      parameters: { rows: [
        { id: "r1", columns: [
          widget("c1", "website-metrics", "Field Notes", "website", blogId),
          widget("c2", "website-metrics", "Pulse Docs", "website", docsId),
        ] },
        { id: "r2", columns: [widget("c3", "traffic-chart", "Field Notes traffic", "website", blogId)] },
      ] },
    },
  ];
  const boardIds: Record<string, string> = {};
  for (const def of boardDefs) {
    const id = uuidFrom(`board:${def.key}`);
    boardIds[def.key] = id;
    await prisma.board.upsert({
      where: { id },
      create: {
        id, name: def.name, description: def.description, type: def.type,
        parameters: def.parameters,
        userId: def.team ? null : demo.id, teamId: def.team ? teamId : null,
        createdBy: demo.id,
      },
      update: {
        name: def.name, description: def.description, type: def.type,
        parameters: def.parameters, deletedAt: null,
        userId: def.team ? null : demo.id, teamId: def.team ? teamId : null,
      },
    });
  }

  await prisma.pulseDashboard.upsert({
    where: { userId: demo.id },
    create: {
      userId: demo.id, name: "Dashboard",
      layout: { rows: [
        { id: "r1", columns: [
          widget("c1", "website-metrics", "Northwind Store", "website", storeId),
          widget("c2", "website-metrics", "Field Notes", "website", blogId),
        ] },
        { id: "r2", columns: [widget("c3", "traffic-chart", "Store traffic", "website", storeId)] },
        { id: "r3", columns: [
          widget("c4", "link-metrics", "Spring sale link", "link", linkIds["spring-sale"]),
          widget("c5", "dimension-table", "Top referrers", "website", storeId, { dimension: "referrer" }),
        ] },
      ] },
    },
    update: {},
  });

  const shareDefs = [
    { key: "store-public", entityId: storeId, shareType: 1, name: "Public store stats", slug: "northwind-store-public", parameters: { allowFiltering: true, theme: "system" }, expiresAt: new Date(now + 30 * 86400000) },
    { key: "board-public", entityId: boardIds["store-overview"], shareType: 4, name: "Public store board", slug: "store-board-public", parameters: { allowFiltering: false, theme: "system" } },
    { key: "link-public", entityId: linkIds["spring-sale"], shareType: 2, name: "Public sale link stats", slug: "spring-sale-public", parameters: { allowFiltering: true, theme: "system" } },
    { key: "pixel-public", entityId: pixelIds["newsletter-open"], shareType: 3, name: "Public newsletter opens", slug: "newsletter-open-public", parameters: { allowFiltering: false, theme: "system" } },
  ];
  for (const def of shareDefs) {
    const id = uuidFrom(`share:${def.key}`);
    await prisma.share.upsert({
      where: { id },
      create: { id, entityId: def.entityId, shareType: def.shareType, name: def.name, slug: def.slug, parameters: def.parameters, expiresAt: "expiresAt" in def ? def.expiresAt : null },
      update: { entityId: def.entityId, shareType: def.shareType, name: def.name, slug: def.slug, parameters: def.parameters, expiresAt: "expiresAt" in def ? def.expiresAt : null },
    });
  }

  // Replay, heatmap, error and operator data for the store and blog.
  // The docs site keeps recording off, so its empty states are real.
  await prisma.website.update({
    where: { id: storeId },
    data: { recorderEnabled: true, replayConfig: { replay: true, heatmaps: true, sampleRate: 0.5, masking: "moderate" } },
  });
  await prisma.website.update({
    where: { id: blogId },
    data: { recorderEnabled: true, replayConfig: { replay: true, heatmaps: true, sampleRate: 0.25, masking: "strict" } },
  });
  await prisma.website.update({
    where: { id: docsId },
    data: { recorderEnabled: false, replayConfig: { replay: true, heatmaps: true, sampleRate: 0.15, masking: "moderate" } },
  });

  const replayPages: Record<string, { path: string; title: string; blocks: [string, string][] }[]> = {
    store: [
      { path: "/", title: "Northwind Store Home", blocks: [["heading", "Gear for cold mornings"], ["text", "Trail shoes, rain jackets and day packs for the season ahead."], ["button", "Shop the sale"], ["button", "Browse products"], ["text", "Free returns within thirty days."]] },
      { path: "/products/trail-shoes", title: "Trail Shoes", blocks: [["heading", "Trail shoes"], ["text", "Grip for wet rock and muddy paths."], ["button", "Add to cart"], ["text", "Sizes 7 to 12, two colours."], ["button", "Size guide"]] },
      { path: "/cart", title: "Your cart", blocks: [["heading", "Your cart"], ["text", "Trail shoes, size 9."], ["input", "Coupon code"], ["button", "Apply coupon"], ["button", "Go to checkout"]] },
      { path: "/checkout", title: "Checkout", blocks: [["heading", "Checkout"], ["input", "Email address"], ["input", "Card number"], ["button", "Pay now"], ["text", "Secure payment, receipt by email."]] },
    ],
    blog: [
      { path: "/", title: "Field Notes Home", blocks: [["heading", "Notes on slow mornings"], ["text", "Small routines that make the day feel wider."], ["button", "Read the latest"], ["text", "New posts every Sunday."]] },
      { path: "/posts/small-gardens", title: "Small Gardens", blocks: [["heading", "Small gardens, steady harvests"], ["text", "What fits on one balcony, and what to plant first."], ["input", "Email for the newsletter"], ["button", "Subscribe"]] },
    ],
  };

  for (const siteKey of ["store", "blog"] as const) {
    const websiteId = siteKey === "store" ? storeId : blogId;
    await prisma.sessionReplaySaved.deleteMany({ where: { websiteId } });
    await prisma.sessionReplay.deleteMany({ where: { websiteId } });
    await prisma.heatmapEvent.deleteMany({ where: { websiteId } });
    await prisma.errorEvent.deleteMany({ where: { websiteId } });
    await prisma.errorIssue.deleteMany({ where: { websiteId } });
    await prisma.errorRateLimit.deleteMany({ where: { websiteId } });
    await prisma.pulseExportLog.deleteMany({ where: { websiteId } });
    await prisma.pulseExportJob.deleteMany({ where: { websiteId } });
    await prisma.pulseImportLog.deleteMany({ where: { websiteId } });
    await prisma.pulseAuditLog.deleteMany({ where: { websiteId } });

    const pages = replayPages[siteKey];
    const replayCount = siteKey === "store" ? 14 : 6;
    for (let i = 0; i < replayCount; i++) {
      const sessionId = uuidFrom(`session:${siteKey}:${i}`);
      const visitId = uuidFrom(`visit:${siteKey}:${i}:0`);
      const startedAt = new Date(now - (i * 7 + 3) * 3600000);
      const pageA = pages[i % pages.length];
      const pageB = pages[(i + 1) % pages.length];
      const snapshot = (page: typeof pageA, t: number) => ({
        t, type: "snapshot", path: page.path, title: page.title,
        width: 1280, height: 800,
        elements: page.blocks.map(([kind, text], index) => ({
          kind, text, x: 90, y: 70 + index * 118,
          w: kind === "button" || kind === "input" ? 320 : 760,
          h: kind === "heading" ? 54 : 44,
        })),
      });
      const events = [
        snapshot(pageA, 0),
        { t: 2400, type: "scroll", path: pageA.path, scrollPct: 38, x: 640, y: 420 },
        { t: 5200, type: "click", path: pageA.path, x: 250, y: 318, label: pageA.blocks[2][1] },
        snapshot(pageB, 6800),
        { t: 9400, type: "scroll", path: pageB.path, scrollPct: 64, x: 640, y: 500 },
        { t: 12100, type: "input", path: pageB.path, x: 250, y: 436, label: pageB.blocks.find((b) => b[0] === "input")?.[1] || "Search", value: "" },
        { t: 15800, type: "click", path: pageB.path, x: 250, y: 554, label: pageB.blocks[pageB.blocks.length - 1][1] },
        { t: 19000 + i * 900, type: "scroll", path: pageB.path, scrollPct: 82, x: 640, y: 620 },
      ];
      await prisma.sessionReplay.create({
        data: {
          id: uuidFrom(`replay:${siteKey}:${i}`), websiteId, sessionId, visitId,
          chunkIndex: 0, events, eventCount: events.length,
          urlPath: pageA.path, startedAt,
          endedAt: new Date(startedAt.getTime() + 19000 + i * 900),
        },
      });
    }
    if (siteKey === "store") {
      await prisma.sessionReplaySaved.create({
        data: {
          id: uuidFrom("replay-saved:checkout"), websiteId,
          visitId: uuidFrom("visit:store:2:0"), name: "Checkout with coupon",
        },
      });
    }

    const heatRows: Record<string, unknown>[] = [];
    pages.forEach((page, pageIndex) => {
      const clicks = siteKey === "store" ? 220 - pageIndex * 35 : 90;
      for (let i = 0; i < clicks; i++) {
        const mobile = i % 5 === 0;
        const cluster = i % 3;
        const cx = cluster === 0 ? 250 : cluster === 1 ? 640 : 420;
        const cy = cluster === 0 ? 318 : cluster === 1 ? 190 : 554;
        heatRows.push({
          id: uuidFrom(`heat-click:${siteKey}:${pageIndex}:${i}`),
          websiteId,
          sessionId: uuidFrom(`session:${siteKey}:${i % 60}`),
          visitId: uuidFrom(`visit:${siteKey}:${i % 60}:0`),
          urlPath: page.path, eventType: 1,
          x: Math.round((mobile ? cx * 0.3 : cx) + (rand() - 0.5) * (mobile ? 50 : 130)),
          y: Math.round(cy + (rand() - 0.5) * 70),
          pageWidth: mobile ? 390 : 1280, pageHeight: 1600,
          viewportWidth: mobile ? 390 : 1280, viewportHeight: mobile ? 844 : 800,
          createdAt: new Date(now - Math.floor(rand() * 20) * 86400000 - Math.floor(rand() * 3600000)),
        });
      }
      for (let i = 0; i < 120; i++) {
        const mobile = i % 4 === 0;
        heatRows.push({
          id: uuidFrom(`heat-scroll:${siteKey}:${pageIndex}:${i}`),
          websiteId,
          sessionId: uuidFrom(`session:${siteKey}:${i % 60}`),
          visitId: uuidFrom(`visit:${siteKey}:${i % 60}:0`),
          urlPath: page.path, eventType: 2,
          pageWidth: mobile ? 390 : 1280, pageHeight: 1600,
          viewportWidth: mobile ? 390 : 1280, viewportHeight: mobile ? 844 : 800,
          scrollPct: Math.round(Math.min(100, 18 + Math.pow(rand(), 1.4) * 82)),
          createdAt: new Date(now - Math.floor(rand() * 20) * 86400000),
        });
      }
    });
    for (let i = 0; i < heatRows.length; i += 500) {
      await prisma.heatmapEvent.createMany({ data: heatRows.slice(i, i + 500) as never[] });
    }

    const errorDefs = siteKey === "store" ? [
      { key: "cart-null", name: "TypeError", message: "Cannot read properties of null (reading 'price')", path: "/cart", count: 46, status: "unresolved", frame: "at CartSummary (cart.js:118:24)" },
      { key: "pay-timeout", name: "Error", message: "Payment request timed out after 8000 ms", path: "/checkout", count: 23, status: "unresolved", frame: "at submitPayment (checkout.js:204:11)" },
      { key: "img-404", name: "Error", message: "Product image failed to load", path: "/products/trail-shoes", count: 31, status: "ignored", frame: "at onImageError (gallery.js:57:9)" },
      { key: "coupon", name: "RangeError", message: "Coupon discount is larger than the cart total", path: "/cart", count: 9, status: "resolved", frame: "at applyCoupon (cart.js:164:15)" },
      { key: "resize", name: "TypeError", message: "ResizeObserver loop limit exceeded", path: "/", count: 14, status: "unresolved", frame: "at observe (layout.js:31:7)" },
    ] : [
      { key: "subscribe", name: "Error", message: "Newsletter form rejected the address", path: "/posts/small-gardens", count: 12, status: "unresolved", frame: "at subscribe (newsletter.js:88:13)" },
      { key: "font", name: "Error", message: "Web font failed to load", path: "/", count: 7, status: "resolved", frame: "at loadFont (theme.js:42:5)" },
    ];
    for (const def of errorDefs) {
      const issueId = uuidFrom(`error-issue:${siteKey}:${def.key}`);
      const firstSeenAt = new Date(now - 18 * 86400000);
      const lastSeenAt = new Date(now - 5 * 3600000);
      await prisma.errorIssue.create({
        data: {
          id: issueId, websiteId,
          fingerprint: createHash("sha256").update(`${siteKey}:${def.key}`).digest("hex").slice(0, 40),
          title: `${def.name}: ${def.message}`, status: def.status,
          firstSeenAt, lastSeenAt,
          resolvedAt: def.status === "resolved" ? new Date(now - 2 * 86400000) : null,
        },
      });
      const rows = Array.from({ length: def.count }, (_, i) => {
        const at = new Date(now - Math.floor(Math.pow(rand(), 1.2) * 18) * 86400000 - Math.floor(rand() * 43200000));
        return {
          id: uuidFrom(`error-event:${siteKey}:${def.key}:${i}`),
          websiteId, issueId,
          sessionId: uuidFrom(`session:${siteKey}:${i % 50}`),
          visitId: uuidFrom(`visit:${siteKey}:${i % 50}:0`),
          name: def.name, message: def.message,
          stack: `${def.name}: ${def.message}\n    ${def.frame}\n    at HTMLButtonElement.onclick (app.js:12:3)`,
          frames: [def.frame, "at HTMLButtonElement.onclick (app.js:12:3)"],
          tags: { page: def.path }, handled: i % 4 === 0,
          urlPath: def.path, release: "2026.12.1", environment: "production",
          browser: weighted(BROWSERS), os: pick(["Windows", "macOS", "Android", "iOS"]),
          device: weighted(DEVICES), createdAt: at,
        };
      });
      await prisma.errorEvent.createMany({ data: rows });
    }
  }

  await prisma.pulseSiteSetting.upsert({
    where: { websiteId: storeId },
    create: { websiteId: storeId, retentionDays: 365, revenueCurrency: "USD" },
    update: { retentionDays: 365 },
  });
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId: blogId },
    create: { websiteId: blogId, retentionDays: 0, revenueCurrency: "USD" },
    update: { retentionDays: 0 },
  });
  const exportJobId = uuidFrom("export-job:store-nightly");
  await prisma.pulseExportJob.create({
    data: {
      id: exportJobId, websiteId: storeId, name: "Nightly events file",
      destination: "local", format: "ndjson", enabled: true,
      config: { folder: "exports", prefix: "northwind" },
      lastRunAt: new Date(now - 86400000),
    },
  });
  await prisma.pulseExportLog.create({
    data: {
      id: uuidFrom("export-log:store-1"), jobId: exportJobId, websiteId: storeId,
      destination: "local", format: "ndjson", rowsExported: 1842, bytes: 512340,
      status: "written", fileName: "nightly-events-file.ndjson",
      createdAt: new Date(now - 86400000),
    },
  });
  await prisma.pulseImportLog.create({
    data: {
      id: uuidFrom("import-log:store-1"), websiteId: storeId, source: "spreadsheet",
      rowsImported: 128, rowsSkipped: 3,
      errors: [{ row: 14, reason: "Date could not be read" }],
      createdAt: new Date(now - 3 * 86400000),
    },
  });
  await prisma.pulseAuditLog.createMany({
    data: [
      { id: uuidFrom("audit:store-1"), userId: demo.id, username: "demo", action: "data.export", websiteId: storeId, details: { format: "csv", rows: 1842 }, createdAt: new Date(now - 2 * 86400000) },
      { id: uuidFrom("audit:store-2"), userId: demo.id, username: "demo", action: "privacy.retention", websiteId: storeId, details: { retentionDays: 365 }, createdAt: new Date(now - 86400000) },
    ],
  });
  console.log("Replays, heatmaps, errors, export, import and privacy data seeded.");


  // Pulse extras: alerts, digests, experiments, uptime, badge, webhooks,
  // custom dashboards, scheduler and mail settings. Delivery targets point
  // at a local sink so the demo never sends anything to a real service.
  const sinkUrl = "http://127.0.0.1:4010/hook";
  for (const websiteId of [storeId, blogId, docsId]) {
    await prisma.pulseAlertLog.deleteMany({ where: { websiteId } });
    await prisma.pulseAlertRule.deleteMany({ where: { websiteId } });
    await prisma.pulseReportLog.deleteMany({ where: { websiteId } });
    await prisma.pulseReportSchedule.deleteMany({ where: { websiteId } });
    await prisma.pulseWebhookDelivery.deleteMany({ where: { websiteId } });
    await prisma.pulseWebhookConfig.deleteMany({ where: { websiteId } });
    await prisma.pulseUptimeCheck.deleteMany({ where: { websiteId } });
    await prisma.pulseUptimeIncident.deleteMany({ where: { websiteId } });
    await prisma.pulseUptimeMonitor.deleteMany({ where: { websiteId } });
    await prisma.pulseExperiment.deleteMany({ where: { websiteId } });
    await prisma.pulseCampaignLink.deleteMany({ where: { websiteId } });
  }
  await prisma.pulseCustomDashboard.deleteMany({ where: { userId: demo.id } });
  await prisma.pulseSchedulerLog.deleteMany({});
  await prisma.pulseSchedulerState.deleteMany({});

  await prisma.pulseSiteSetting.upsert({
    where: { websiteId: storeId },
    create: { websiteId: storeId, retentionDays: 365, retentionAutoDelete: true, revenueCurrency: "USD", badgeEnabled: true, badgeToken: "northwind-badge-demo", statusEnabled: true, statusSlug: "northwind-store-8f42c1" },
    update: { badgeEnabled: true, badgeToken: "northwind-badge-demo", revenueCurrency: "USD", filterBots: true, retentionAutoDelete: true, statusEnabled: true, statusSlug: "northwind-store-8f42c1" },
  });
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId: blogId },
    create: { websiteId: blogId, retentionDays: 0, revenueCurrency: "USD", badgeEnabled: true, badgeToken: "field-notes-badge-demo" },
    update: { badgeEnabled: true, badgeToken: "field-notes-badge-demo" },
  });

  const alertDefs = [
    { key: "traffic-spike", websiteId: storeId, name: "Traffic spike", metric: "pageviews", condition: "spike", threshold: 50, windowHours: 24, cooldownMinutes: 1440, channel: "webhook", channelTarget: sinkUrl, channelSecret: null, enabled: true },
    { key: "quiet-store", websiteId: storeId, name: "Store went quiet", metric: "visitors", condition: "nodata", threshold: 0, windowHours: 6, cooldownMinutes: 360, channel: "email", channelTarget: "demo@example.com", channelSecret: null, enabled: true },
    { key: "blog-drop", websiteId: blogId, name: "Blog traffic drop", metric: "visitors", condition: "drop", threshold: 40, windowHours: 48, cooldownMinutes: 2880, channel: "slack", channelTarget: sinkUrl, channelSecret: null, enabled: false },
  ];
  for (const def of alertDefs) {
    await prisma.pulseAlertRule.create({
      data: {
        id: uuidFrom(`alert:${def.key}`), websiteId: def.websiteId, name: def.name,
        metric: def.metric, condition: def.condition, threshold: def.threshold,
        windowHours: def.windowHours, channel: def.channel,
        channelTarget: def.channelTarget, channelSecret: def.channelSecret,
        enabled: def.enabled, cooldownMinutes: def.cooldownMinutes,
        lastFiredAt: def.key === "traffic-spike" ? new Date(now - 26 * 3600000) : null,
      },
    });
  }
  await prisma.pulseAlertLog.createMany({
    data: [
      { id: uuidFrom("alert-log:spike-1"), ruleId: uuidFrom("alert:traffic-spike"), websiteId: storeId, fired: true, message: "Northwind Store: pageviews reached 412 in the last 24 hours (previous window 238, +73.1%). Rule: Traffic spike.", currentValue: 412, baselineValue: 238, delivered: true, channel: "webhook", deliveryStatus: "HTTP 200", createdAt: new Date(now - 26 * 3600000) },
      { id: uuidFrom("alert-log:spike-2"), ruleId: uuidFrom("alert:traffic-spike"), websiteId: storeId, fired: false, message: "pageviews 96 in the last 24 hours, previous window 88 (+9.1%). Rule did not fire.", currentValue: 96, baselineValue: 88, delivered: false, channel: "webhook", deliveryStatus: "not-sent", createdAt: new Date(now - 2 * 3600000) },
      { id: uuidFrom("alert-log:spike-held"), ruleId: uuidFrom("alert:traffic-spike"), websiteId: storeId, fired: false, message: "Northwind Store: pageviews reached 430 in the last 24 hours (previous window 238, +80.7%). Rule: Traffic spike. Not sent again: this rule is in its cooldown.", currentValue: 430, baselineValue: 238, delivered: false, channel: "webhook", deliveryStatus: "cooldown", createdAt: new Date(now - 25 * 3600000) },
      { id: uuidFrom("alert-log:quiet-1"), ruleId: uuidFrom("alert:quiet-store"), websiteId: storeId, fired: false, message: "visitors 14 in the last 6 hours, previous window 11 (+27.3%). Rule did not fire.", currentValue: 14, baselineValue: 11, delivered: false, channel: "email", deliveryStatus: "not-sent", createdAt: new Date(now - 3600000) },
    ],
  });

  const reportDefs = [
    { key: "store-weekly", websiteId: storeId, name: "Weekly store digest", frequency: "weekly", sendWeekday: 1, sendHour: 9, timezone: "Asia/Kolkata", channel: "email", channelTarget: "demo@example.com", enabled: true, lastSentAt: new Date(now - 3 * 86400000) },
    { key: "store-daily", websiteId: storeId, name: "Daily store summary", frequency: "daily", channel: "webhook", channelTarget: sinkUrl, enabled: true, lastSentAt: new Date(now - 20 * 3600000) },
    { key: "blog-weekly", websiteId: blogId, name: "Weekly blog digest", frequency: "weekly", sendWeekday: 5, sendHour: 8, timezone: "UTC", channel: "discord", channelTarget: sinkUrl, enabled: true, lastSentAt: new Date(now - 2 * 86400000) },
    { key: "store-monthly", websiteId: storeId, name: "Monthly store report", frequency: "monthly", sendDayOfMonth: 1, sendHour: 9, timezone: "Asia/Kolkata", channel: "email", channelTarget: "demo@example.com", enabled: true, lastSentAt: new Date(now - 12 * 86400000) },
  ];
  for (const def of reportDefs) {
    await prisma.pulseReportSchedule.create({
      data: {
        id: uuidFrom(`report:${def.key}`), websiteId: def.websiteId, name: def.name,
        frequency: def.frequency,
        sendWeekday: "sendWeekday" in def ? def.sendWeekday : 1,
        sendDayOfMonth: "sendDayOfMonth" in def ? def.sendDayOfMonth : 1,
        format: def.frequency === "monthly" ? "pdf" : "text",
        sendHour: "sendHour" in def ? def.sendHour : 9,
        timezone: "timezone" in def ? def.timezone : "UTC",
        channel: def.channel, channelTarget: def.channelTarget,
        enabled: def.enabled, lastSentAt: def.lastSentAt,
      },
    });
  }
  await prisma.pulseReportLog.createMany({
    data: [
      { id: uuidFrom("report-log:weekly-1"), scheduleId: uuidFrom("report:store-weekly"), websiteId: storeId, summary: { days: 7, visitors: 212, pageviews: 684, visits: 268, bounceRate: 41 }, csv: "section,name,pageviews\npage,/,231\npage,/products,164\n", delivered: true, channel: "email", deliveryStatus: "sent", createdAt: new Date(now - 3 * 86400000) },
      { id: uuidFrom("report-log:daily-1"), scheduleId: uuidFrom("report:store-daily"), websiteId: storeId, summary: { days: 1, visitors: 38, pageviews: 121, visits: 47, bounceRate: 38 }, csv: "section,name,pageviews\npage,/,44\n", delivered: true, channel: "webhook", deliveryStatus: "HTTP 200", createdAt: new Date(now - 20 * 3600000) },
    ],
  });

  // One running experiment with real exposure and conversion events, one
  // draft, so results and empty states both show.
  await prisma.pulseExperiment.createMany({
    data: [
      { id: uuidFrom("experiment:checkout-button"), websiteId: storeId, name: "Checkout button wording", key: "checkout-button", status: "running", conversionEvent: "purchase", variants: [{ name: "Control", weight: 50 }, { name: "Pay now", weight: 50 }] },
      { id: uuidFrom("experiment:hero-copy"), websiteId: storeId, name: "Home page headline", key: "hero-copy", status: "draft", conversionEvent: "add-to-cart", variants: [{ name: "Control", weight: 50 }, { name: "Gear for cold mornings", weight: 50 }] },
      { id: uuidFrom("experiment:subscribe"), websiteId: blogId, name: "Subscribe box position", key: "subscribe-box", status: "paused", conversionEvent: "newsletter-signup", variants: [{ name: "Control", weight: 50 }, { name: "Top of post", weight: 50 }] },
    ],
  });
  const expSessions: Record<string, unknown>[] = [];
  const expEvents: Record<string, unknown>[] = [];
  const expData: Record<string, unknown>[] = [];
  for (let i = 0; i < 240; i++) {
    const sessionId = uuidFrom(`exp-session:${i}`);
    const variant = i % 2 === 0 ? "Control" : "Pay now";
    const at = new Date(now - Math.floor(rand() * 20 + 1) * 86400000 - Math.floor(rand() * 3600000));
    expSessions.push({
      id: sessionId, websiteId: storeId, browser: weighted(BROWSERS),
      os: pick(["Windows", "macOS", "Android", "iOS"]), device: weighted(DEVICES),
      screen: "1440x900", language: "en", country: weighted(COUNTRIES),
      createdAt: new Date(now - 30 * 86400000),
    });
    const exposureId = uuidFrom(`exp-exposure:${i}`);
    expEvents.push({
      id: exposureId, websiteId: storeId, sessionId,
      visitId: uuidFrom(`exp-visit:${i}`), urlPath: "/checkout",
      eventType: 2, eventName: "experiment-exposure", hostname: "shop.example.com",
      createdAt: at,
    });
    expData.push(
      { id: uuidFrom(`exp-data:${i}:experiment`), websiteId: storeId, websiteEventId: exposureId, dataKey: "experiment", stringValue: "checkout-button", dataType: 1, createdAt: at },
      { id: uuidFrom(`exp-data:${i}:variant`), websiteId: storeId, websiteEventId: exposureId, dataKey: "variant", stringValue: variant, dataType: 1, createdAt: at },
    );
    const converts = variant === "Control" ? rand() < 0.18 : rand() < 0.27;
    if (converts) {
      expEvents.push({
        id: uuidFrom(`exp-purchase:${i}`), websiteId: storeId, sessionId,
        visitId: uuidFrom(`exp-visit:${i}`), urlPath: "/checkout",
        eventType: 2, eventName: "purchase", hostname: "shop.example.com",
        createdAt: new Date(at.getTime() + 600000),
      });
    }
  }
  await prisma.session.createMany({ data: expSessions as never[] });
  await prisma.websiteEvent.createMany({ data: expEvents as never[] });
  await prisma.eventData.createMany({ data: expData as never[] });

  // A few broken-page and spam-referrer visits so data quality has
  // something honest to report.
  const qualitySessions: Record<string, unknown>[] = [];
  const qualityEvents: Record<string, unknown>[] = [];
  for (let i = 0; i < 30; i++) {
    const sessionId = uuidFrom(`quality-session:${i}`);
    qualitySessions.push({
      id: sessionId, websiteId: storeId, browser: "Chrome", os: "Windows",
      device: "desktop", screen: "1440x900", language: "en", country: "US",
      createdAt: new Date(now - 30 * 86400000),
    });
    const broken = i < 18;
    const brokenPaths = ["/old-sale-page", "/products/retired-boots", "/spring-2024"];
    qualityEvents.push({
      id: uuidFrom(`quality-event:${i}`), websiteId: storeId, sessionId,
      visitId: uuidFrom(`quality-visit:${i}`),
      urlPath: broken ? brokenPaths[i % brokenPaths.length] : "/",
      pageTitle: broken ? "404 Not Found" : "Northwind Store Home",
      referrerDomain: broken
        ? ["google.com", "partner-blog.example.com", null][i % 3] : "semalt.com",
      referrerPath: broken && i % 3 === 1 ? "/gear-roundup" : null,
      statusCode: broken && i % 2 === 0 ? 404 : null,
      eventType: 1, hostname: "shop.example.com",
      createdAt: new Date(now - Math.floor(rand() * 14 + 1) * 86400000),
    });
  }
  await prisma.session.createMany({ data: qualitySessions as never[] });
  await prisma.websiteEvent.createMany({ data: qualityEvents as never[] });

  // Flagged bot visits, so the bot filter has something to filter and
  // turning it off visibly changes the numbers.
  const botSessions: Record<string, unknown>[] = [];
  const botEvents: Record<string, unknown>[] = [];
  for (let i = 0; i < 24; i++) {
    const sessionId = uuidFrom(`bot-session:${i}`);
    botSessions.push({
      id: sessionId, websiteId: storeId, browser: "Unknown", os: "Unknown",
      device: "desktop", screen: null, language: "en", country: "US",
      isBot: true, createdAt: new Date(now - 30 * 86400000),
    });
    botEvents.push({
      id: uuidFrom(`bot-event:${i}`), websiteId: storeId, sessionId,
      visitId: uuidFrom(`bot-visit:${i}`),
      urlPath: ["/", "/products", "/products/trail-shoes"][i % 3],
      pageTitle: "Northwind Store", eventType: 1,
      hostname: "shop.example.com",
      createdAt: new Date(now - Math.floor(rand() * 10 + 1) * 86400000),
    });
  }
  await prisma.session.createMany({ data: botSessions as never[] });
  await prisma.websiteEvent.createMany({ data: botEvents as never[] });

  // Saved campaign links matching seeded campaign traffic.
  await prisma.pulseCampaignLink.createMany({
    data: [
      {
        id: uuidFrom("campaign-link:newsletter"), websiteId: storeId,
        name: "Spring newsletter hero",
        url: "https://shop.example.com/?utm_source=newsletter&utm_medium=email&utm_campaign=spring&utm_content=hero",
        source: "newsletter", medium: "email", campaign: "spring",
        term: null, content: "hero", createdBy: demo.id,
        createdAt: new Date(now - 20 * 86400000),
      },
      {
        id: uuidFrom("campaign-link:trail-shoes"), websiteId: storeId,
        name: "Trail shoes search ad",
        url: "https://shop.example.com/products/trail-shoes?utm_source=google&utm_medium=cpc&utm_campaign=trail-shoes&utm_term=trail+shoes&utm_content=ad-a",
        source: "google", medium: "cpc", campaign: "trail-shoes",
        term: "trail shoes", content: "ad-a", createdBy: demo.id,
        createdAt: new Date(now - 18 * 86400000),
      },
    ],
  });

  // A deploy marker from the webhook, next to the manual annotations.
  await prisma.annotation.create({
    data: {
      id: uuidFrom("annotation:deploy"), websiteId: storeId, userId: null,
      date: new Date(now - 2 * 86400000), allDay: false,
      note: "Deploy (1.4.0)", source: "deploy",
      externalId: "seed-deploy-1.4.0",
    },
  });

  // Slow checkout vitals so the LCP ranking has a clear slowest page.
  const slowSessions: Record<string, unknown>[] = [];
  const slowEvents: Record<string, unknown>[] = [];
  for (let i = 0; i < 18; i++) {
    const sessionId = uuidFrom(`slow-session:${i}`);
    slowSessions.push({
      id: sessionId, websiteId: storeId, browser: "Chrome", os: "Android",
      device: "mobile", screen: "390x844", language: "en", country: "IN",
      createdAt: new Date(now - 30 * 86400000),
    });
    slowEvents.push({
      id: uuidFrom(`slow-event:${i}`), websiteId: storeId, sessionId,
      visitId: uuidFrom(`slow-visit:${i}`), urlPath: "/checkout",
      eventType: 5, hostname: "shop.example.com",
      lcp: 4200 + i * 90, inp: 260 + i * 6, cls: 0.18,
      fcp: 2100 + i * 40, ttfb: 900 + i * 20,
      createdAt: new Date(now - Math.floor(rand() * 12 + 1) * 86400000),
    });
  }
  await prisma.session.createMany({ data: slowSessions as never[] });
  await prisma.websiteEvent.createMany({ data: slowEvents as never[] });

  const monitorId = uuidFrom("uptime:store");
  await prisma.pulseUptimeMonitor.create({
    data: {
      id: monitorId, websiteId: storeId, enabled: true,
      url: "http://127.0.0.1:4010/health", intervalMinutes: 5,
      notifyWebhookUrl: sinkUrl, lastCheckedAt: new Date(now - 4 * 60000),
    },
  });
  const checkRows: Record<string, unknown>[] = [];
  for (let i = 0; i < 120; i++) {
    const down = i === 40 || i === 41 || i === 88;
    checkRows.push({
      id: uuidFrom(`uptime-check:${i}`), monitorId, websiteId: storeId,
      up: !down, status: down ? 503 : 200,
      responseMs: down ? 4200 : 90 + Math.floor(rand() * 160),
      error: down ? "HTTP 503" : null,
      createdAt: new Date(now - (119 - i) * 6 * 3600000),
    });
  }
  await prisma.pulseUptimeCheck.createMany({ data: checkRows as never[] });
  await prisma.pulseUptimeIncident.createMany({
    data: [
      { id: uuidFrom("uptime-incident:1"), monitorId, websiteId: storeId, startedAt: new Date(now - 79 * 6 * 3600000), endedAt: new Date(now - 77 * 6 * 3600000), notified: true },
      { id: uuidFrom("uptime-incident:2"), monitorId, websiteId: storeId, startedAt: new Date(now - 31 * 6 * 3600000), endedAt: new Date(now - 30 * 6 * 3600000), notified: true },
      { id: uuidFrom("uptime-incident:3"), monitorId, websiteId: storeId, startedAt: new Date(now - 3 * 3600000 - 42 * 60000), endedAt: new Date(now - 3 * 3600000), notified: true },
    ],
  });

  await prisma.pulseWebhookConfig.create({
    data: {
      websiteId: storeId, url: sinkUrl, events: "pageview,event",
      secret: "demo-webhook-secret", enabled: true,
    },
  });
  await prisma.pulseWebhookDelivery.createMany({
    data: [
      { id: uuidFrom("webhook-delivery:1"), websiteId: storeId, eventType: 1, eventName: null, urlPath: "/", ok: true, status: 200, createdAt: new Date(now - 50 * 60000) },
      { id: uuidFrom("webhook-delivery:2"), websiteId: storeId, eventType: 2, eventName: "add-to-cart", urlPath: "/products/trail-shoes", ok: true, status: 200, createdAt: new Date(now - 32 * 60000) },
      { id: uuidFrom("webhook-delivery:3"), websiteId: storeId, eventType: 1, eventName: null, urlPath: "/cart", ok: false, status: 500, error: null, createdAt: new Date(now - 9 * 60000) },
    ],
  });

  await prisma.pulseCustomDashboard.createMany({
    data: [
      {
        id: uuidFrom("custom-dashboard:store"), userId: demo.id, name: "Store at a glance",
        layout: { columns: 2, widgets: [
          { id: "w1", type: "visitors", websiteId: storeId, title: "Store visitors" },
          { id: "w2", type: "revenue", websiteId: storeId, title: "Store revenue" },
          { id: "w3", type: "trend", websiteId: storeId, title: "Store trend" },
          { id: "w4", type: "top-pages", websiteId: storeId, title: "Top store pages" },
          { id: "w5", type: "online", websiteId: storeId, title: "Online now" },
          { id: "w6", type: "device-split", websiteId: storeId, title: "Devices" },
        ] },
      },
      {
        id: uuidFrom("custom-dashboard:all"), userId: demo.id, name: "All sites",
        layout: { columns: 3, widgets: [
          { id: "w1", type: "visitors", websiteId: storeId, title: "Northwind Store" },
          { id: "w2", type: "visitors", websiteId: blogId, title: "Field Notes" },
          { id: "w3", type: "visitors", websiteId: docsId, title: "Pulse Docs" },
          { id: "w4", type: "top-referrers", websiteId: blogId, title: "Blog referrers" },
          { id: "w5", type: "top-countries", websiteId: storeId, title: "Store countries" },
          { id: "w6", type: "bounce", websiteId: storeId, title: "Store bounce rate" },
        ] },
      },
    ],
  });

  await prisma.pulseOnboarding.upsert({
    where: { userId: demo.id },
    create: { userId: demo.id, dismissed: false, passwordChanged: true, snippetConfirmed: true },
    update: { passwordChanged: true, snippetConfirmed: true },
  });
  await prisma.pulseSettings.upsert({
    where: { id: 1 },
    create: { id: 1, smtpHost: "127.0.0.1", smtpPort: 4025, smtpSecure: false, fromName: "Pulse", fromEmail: "pulse@example.com" },
    update: {},
  });
  await prisma.pulseSchedulerConfig.upsert({
    where: { id: 1 }, create: { id: 1, enabled: true }, update: {},
  });
  await prisma.pulseSchedulerState.createMany({
    data: [
      { job: "alerts", lastRunAt: new Date(now - 12 * 60000), nextDueAt: new Date(now + 3 * 60000), lastResult: "2 rules evaluated, 0 fired" },
      { job: "reports", lastRunAt: new Date(now - 40 * 60000), nextDueAt: new Date(now + 20 * 60000), lastResult: "0 digests due, 0 delivered" },
      { job: "uptime", lastRunAt: new Date(now - 4 * 60000), nextDueAt: new Date(now + 60000), lastResult: "1 monitors probed, 1 up" },
      { job: "retention", lastRunAt: new Date(now - 20 * 3600000), nextDueAt: new Date(now + 4 * 3600000), lastResult: "Retention cleanup across 1 website" },
    ],
  });
  await prisma.pulseSchedulerLog.createMany({
    data: [
      { id: uuidFrom("scheduler-log:alerts"), job: "alerts", ok: true, items: 2, detail: "2 rules evaluated, 0 fired", createdAt: new Date(now - 12 * 60000) },
      { id: uuidFrom("scheduler-log:uptime"), job: "uptime", ok: true, items: 1, detail: "1 monitors probed, 1 up", createdAt: new Date(now - 4 * 60000) },
      { id: uuidFrom("scheduler-log:reports"), job: "reports", ok: true, items: 0, detail: "0 digests due, 0 delivered", createdAt: new Date(now - 40 * 60000) },
    ],
  });
  console.log("Pulse extras seeded: alerts, digests, experiments, uptime, badge, webhooks and dashboards.");


  // Batch three demo data: search referrers with and without keywords,
  // engagement events, and identified visitors who first arrived in
  // earlier months and came back.
  {
    const b3Sessions: Record<string, unknown>[] = [];
    const b3Events: Record<string, unknown>[] = [];
    const b3Data: Record<string, unknown>[] = [];
    const addSession = (key: string, distinctId: string | null, at: Date) => {
      const id = uuidFrom(`batch3-session:${key}`);
      b3Sessions.push({
        id, websiteId: storeId, browser: "Chrome", os: "Windows",
        device: "desktop", screen: "1440x900", language: "en", country: "US",
        distinctId, createdAt: at,
      });
      return id;
    };
    const addEvent = (
      key: string, sessionId: string, at: Date, urlPath: string,
      eventName: string | null, extra: Record<string, unknown> = {},
      props: Record<string, string | number> = {},
    ) => {
      const id = uuidFrom(`batch3-event:${key}`);
      b3Events.push({
        id, websiteId: storeId, sessionId,
        visitId: uuidFrom(`batch3-visit:${key}`), urlPath,
        eventType: eventName ? 2 : 1, eventName,
        hostname: "shop.example.com", createdAt: at, ...extra,
      });
      for (const [dataKey, value] of Object.entries(props)) {
        b3Data.push({
          id: uuidFrom(`batch3-data:${key}:${dataKey}`), websiteId: storeId,
          websiteEventId: id, dataKey, createdAt: at,
          ...(typeof value === "number"
            ? { numberValue: value, dataType: 2 }
            : { stringValue: value, dataType: 1 }),
        });
      }
    };

    const searchRows: [string, string | null, string][] = [
      ["www.google.com", null, "/products/trail-shoes"],
      ["www.google.com", null, "/"],
      ["www.google.com", "q=waterproof+trail+shoes", "/products/trail-shoes"],
      ["duckduckgo.com", "q=trail+shoes+for+wet+rock", "/products/trail-shoes"],
      ["duckduckgo.com", "q=rain+jacket+care", "/products/rain-jacket"],
      ["www.bing.com", "q=day+pack+size+guide", "/products/day-pack"],
      ["www.bing.com", null, "/products"],
      ["search.brave.com", "q=waterproof+trail+shoes", "/products/trail-shoes"],
      ["www.ecosia.org", "q=wool+socks+for+hiking", "/products/wool-socks"],
      ["search.yahoo.com", "p=trail+running+gear", "/products"],
    ];
    for (let i = 0; i < 80; i++) {
      const [domain, query, path] = searchRows[i % searchRows.length];
      const at = new Date(now - (3 + (i % 24)) * 86400000 - (i % 9) * 3600000);
      const sessionId = addSession(`search:${i}`, null, at);
      addEvent(`search:${i}`, sessionId, at, path, null, {
        referrerDomain: domain, referrerPath: "/search",
        referrerQuery: query, pageTitle: "Northwind Store",
      });
    }

    const scrollPaths: [string, number][] = [
      ["/products/trail-shoes", 82], ["/", 64], ["/about", 91],
      ["/products/rain-jacket", 73], ["/checkout", 48],
    ];
    for (let i = 0; i < 70; i++) {
      const at = new Date(now - (2 + (i % 20)) * 86400000 - (i % 7) * 3600000);
      const sessionId = addSession(`eng:${i}`, null, at);
      const [path, baseDepth] = scrollPaths[i % scrollPaths.length];
      const depth = Math.max(12, Math.min(100, baseDepth + ((i * 13) % 41) - 20));
      addEvent(`scroll:${i}`, sessionId, at, path, "scroll-depth", {}, { depth });
      if (i % 2 === 0) {
        const outbound: [string, string][] = [
          ["github.com", "/example/trail-guide"],
          ["en.wikipedia.org", "/wiki/Trail_running"],
          ["www.youtube.com", "/watch"],
          ["partner-blog.example.com", "/gear-roundup"],
        ];
        const [domain, destPath] = outbound[i % outbound.length];
        addEvent(`outbound:${i}`, sessionId, at, path, "outbound-click", {}, {
          destinationDomain: domain, destinationPath: destPath,
        });
      }
      if (i % 3 === 0) {
        const files: [string, string][] = [
          ["size-guide.pdf", "pdf"], ["care-instructions.pdf", "pdf"],
          ["trail-map.zip", "zip"], ["price-list.csv", "csv"],
        ];
        const [fileName, extension] = files[i % files.length];
        addEvent(`download:${i}`, sessionId, at, path, "file-download", {}, {
          fileName, extension, destinationDomain: "shop.example.com",
          destinationPath: `/files/${fileName}`,
        });
      }
      if (i % 4 === 0) {
        const forms: [string, string, number][] = [
          ["newsletter", "/newsletter", 1],
          ["contact", "/contact", 4],
          ["checkout", "/checkout", 9],
        ];
        const [formName, actionPath, fieldCount] = forms[i % forms.length];
        addEvent(`form:${i}`, sessionId, at, path, "form-submit", {}, {
          formName, actionPath, method: "POST", fieldCount,
        });
      }
    }

    const cohortSizes = [42, 38, 34, 30, 26];
    cohortSizes.forEach((size, cohortIndex) => {
      const monthsAgo = cohortSizes.length - 1 - cohortIndex;
      for (let i = 0; i < size; i++) {
        const first = new Date(now);
        first.setUTCMonth(first.getUTCMonth() - monthsAgo);
        first.setUTCDate(Math.min(3 + (i % 18), 24));
        if (first.getTime() > now - 3 * 86400000) {
          first.setTime(now - (3 + (i % 10)) * 86400000);
        }
        const sessionId = addSession(
          `cohort:${monthsAgo}:${i}`, `batch3-visitor-${monthsAgo}-${i}`, first);
        addEvent(`cohort-first:${monthsAgo}:${i}`, sessionId, first, "/", null, {
          pageTitle: "Northwind Store",
        });
        for (let offset = 1; offset <= monthsAgo; offset++) {
          const returns = (i * 7 + offset * 3) % 10 < Math.max(2, 6 - offset);
          if (!returns) continue;
          const at = new Date(first);
          at.setUTCMonth(at.getUTCMonth() + offset);
          if (at.getTime() > now - 2 * 86400000) {
            at.setTime(now - (2 + (i % 8)) * 86400000);
          }
          if (at.getTime() <= first.getTime()) continue;
          addEvent(`cohort-return:${monthsAgo}:${i}:${offset}`, sessionId, at,
            "/products", null, { pageTitle: "Northwind Store Products" });
        }
      }
    });

    await prisma.session.createMany({ data: b3Sessions as never[] });
    await prisma.websiteEvent.createMany({ data: b3Events as never[] });
    await prisma.eventData.createMany({ data: b3Data as never[] });
    console.log("Batch three data seeded: search keywords, engagement and monthly cohorts.");
  }

  // Account security seed: Maya has two-factor sign-in on with a
  // generated secret printed once in the seed output, demo has a
  // generated read-only API key printed once, and a view-only account
  // exists for checking read-only access. Policies start off.
  const viewer = await seededUser(
    "viewer",
    { role: "view-only", displayName: "Viewer" },
    { role: "view-only", twoFactorRequired: false },
  );
  await prisma.user.updateMany({
    where: { username: { in: ["admin", "demo", "maya", "arjun", "sara"] } },
    data: { twoFactorRequired: false },
  });
  await prisma.team.updateMany({ data: { twoFactorRequired: false } });
  await prisma.appSetting.upsert({
    where: { key: "two_factor_required_global" },
    create: { key: "two_factor_required_global", value: "false" },
    update: { value: "false" },
  });
  const existingTwoFactor = await prisma.twoFactorAuth.findUnique({
    where: { userId: extraUsers.maya.id },
  });
  const base32 = (buffer: Buffer) => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0; let value = 0; let out = "";
    for (const byte of buffer) {
      value = (value << 8) | byte; bits += 8;
      while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
    return out;
  };
  const mayaSecret = base32(randomBytes(20));
  const cipherKey = createHash("sha256")
    .update(`pulse-two-factor:${process.env.APP_SECRET || "pulse-development-secret"}`)
    .digest();
  const iv = Buffer.from("pulse-seed-iv-12".slice(0, 12));
  const cipher = createCipheriv("aes-256-gcm", cipherKey, iv);
  const cipherBody = Buffer.concat([cipher.update(mayaSecret, "utf8"), cipher.final()]);
  const mayaSecretEncrypted = ["v1", iv.toString("base64"),
    cipher.getAuthTag().toString("base64"), cipherBody.toString("base64")].join(":");
  const backupCodes = [0, 1, 2].map(() =>
    randomBytes(4).toString("hex").toUpperCase().replace(/(.{4})(.{4})/, "$1-$2"));
  if (!existingTwoFactor?.enabled) {
    await prisma.twoFactorAuth.upsert({
      where: { userId: extraUsers.maya.id },
      create: {
        userId: extraUsers.maya.id, secretEncrypted: mayaSecretEncrypted,
        enabled: true, confirmedAt: new Date(now - 6 * 86400000),
      },
      update: {
        secretEncrypted: mayaSecretEncrypted, pendingSecretEncrypted: null,
        enabled: true, confirmedAt: new Date(now - 6 * 86400000),
      },
    });
    await prisma.twoFactorBackupCode.deleteMany({ where: { userId: extraUsers.maya.id } });
    await prisma.twoFactorBackupCode.createMany({
      data: backupCodes.map((code, index) => ({
        id: uuidFrom(`maya-backup:${index}`), userId: extraUsers.maya.id,
        codeHash: createHash("sha256").update(code.replace("-", "")).digest("hex"),
      })),
    });
    generatedCredentials.push(`maya two-factor secret: ${mayaSecret}`);
    generatedCredentials.push(`maya backup codes: ${backupCodes.join(", ")}`);
  }
  await prisma.twoFactorOtpUsed.deleteMany({ where: { userId: extraUsers.maya.id } });
  await prisma.twoFactorRateLimit.deleteMany({ where: { userId: extraUsers.maya.id } });
  const demoKeyPlain = `pulse_${randomBytes(24).toString("hex")}`;
  await prisma.apiKey.deleteMany({
    where: { userId: demo.id, name: "Reporting script" },
  });
  await prisma.apiKey.create({
    data: {
      id: uuidFrom("api-key:demo-reporting"), userId: demo.id,
      name: "Reporting script", scope: "read", keyPrefix: demoKeyPlain.slice(0, 14),
      keyHash: createHash("sha256").update(demoKeyPlain).digest("hex"),
      lastUsedAt: new Date(now - 5 * 3600000),
      createdAt: new Date(now - 9 * 86400000),
    },
  });
  generatedCredentials.push(`demo reporting API key (read-only): ${demoKeyPlain}`);
  await prisma.pulseAuditLog.createMany({
    data: [
      { id: uuidFrom("audit:security-1"), userId: admin.id, username: "admin", action: "user.create", websiteId: null, details: { username: "viewer", role: "view-only" }, createdAt: new Date(now - 4 * 86400000) },
      { id: uuidFrom("audit:security-2"), userId: extraUsers.maya.id, username: "maya", action: "two-factor.enable", websiteId: null, details: {}, createdAt: new Date(now - 6 * 86400000) },
      { id: uuidFrom("audit:security-3"), userId: demo.id, username: "demo", action: "api-key.create", websiteId: null, details: { name: "Reporting script" }, createdAt: new Date(now - 9 * 86400000) },
    ],
    skipDuplicates: true,
  });
  void viewer;
  console.log("Account security seeded: two-factor for maya, a demo API key, view-only account.");

  console.log("Team, links, pixels, boards, shares and dashboard seeded.");
  console.log("Seed complete.");
  if (generatedCredentials.length) {
    console.log("Generated credentials, shown once. Store them now; every seeded account must change its password at first sign-in:");
    for (const line of generatedCredentials) console.log(`  ${line}`);
  } else {
    console.log("Existing accounts kept their passwords. No new credentials were generated.");
  }
}

main()
  .catch((error) => { console.error(error); process.exit(1); })
  .finally(() => prisma.$disconnect());
