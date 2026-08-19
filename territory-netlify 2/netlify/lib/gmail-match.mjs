// Match Gmail participants to Territory accounts.
// Pure functions — safe to unit test without Netlify or Google APIs.

export const INTERNAL_DOMAINS = [
  "monday.com",
  "resource.calendar.google.com",
  "calendar.google.com",
  "gong.io",
  "workperfect.io",
  "adaptivepace.com",
  "gaco.com.au",
  "fruitionservices.io",
  "gro3.com"
];

export const GENERIC_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "icloud.com.au"
]);

export function normalizeEmail(raw = "") {
  const match = String(raw).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : "";
}

export function parseAddressHeader(header = "") {
  if (!header) return [];
  return header
    .split(",")
    .map(part => normalizeEmail(part.trim()))
    .filter(Boolean);
}

export function domainOf(email = "") {
  const at = email.indexOf("@");
  return at === -1 ? "" : email.slice(at + 1).toLowerCase();
}

export function isInternalEmail(email = "") {
  const domain = domainOf(email);
  return INTERNAL_DOMAINS.some(d => domain === d || domain.endsWith("." + d));
}

export function displayNameFromHeader(header = "", fallbackEmail = "") {
  const angle = header.match(/^\s*"?([^"<]+)"?\s*<[^>]+>/);
  if (angle) return angle[1].trim();
  return fallbackEmail.split("@")[0] || header || "";
}

export function accountContacts(account) {
  if (Array.isArray(account.contacts) && account.contacts.length) {
    return account.contacts;
  }
  if (account.contact || account.email) {
    return [{ name: account.contact || "", email: account.email || "", role: "" }];
  }
  return [];
}

export function buildAccountIndex(accounts = []) {
  const byEmail = new Map();
  const byDomain = new Map();

  for (const account of accounts) {
    for (const contact of accountContacts(account)) {
      const email = normalizeEmail(contact.email);
      if (!email) continue;
      byEmail.set(email, { account, contact, matchedBy: "email" });
      const domain = domainOf(email);
      if (domain && !GENERIC_DOMAINS.has(domain) && !isInternalEmail(email)) {
        if (!byDomain.has(domain)) byDomain.set(domain, { account, contact, matchedBy: "domain" });
      }
    }
  }

  return { byEmail, byDomain };
}

export function matchParticipants(participants = [], index) {
  const external = [...new Set(participants.map(normalizeEmail).filter(Boolean))]
    .filter(email => !isInternalEmail(email));

  for (const email of external) {
    const hit = index.byEmail.get(email);
    if (hit) return { ...hit, email, unmatched: false };
  }

  for (const email of external) {
    const hit = index.byDomain.get(domainOf(email));
    if (hit) return { ...hit, email, unmatched: false };
  }

  return {
    account: null,
    contact: null,
    matchedBy: null,
    email: external[0] || "",
    unmatched: external.length > 0
  };
}

export function classifyDirection(fromEmail, userEmail) {
  return normalizeEmail(fromEmail) === normalizeEmail(userEmail) ? "sent" : "received";
}

export function latestInboundNeedsReply(messages = [], userEmail = "") {
  if (!messages.length) return false;
  const sorted = [...messages].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return classifyDirection(sorted[0].from, userEmail) === "received";
}

export function daysSince(isoDate, now = Date.now()) {
  if (!isoDate) return null;
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.floor((now - ts) / 86400000);
}

export function isStaleAccount({ lastOutreachAt, lastMeetingAt, stage }, now = Date.now()) {
  if (["Churned", "Whitespace"].includes(stage)) return false;
  const lastTouch = [lastOutreachAt, lastMeetingAt]
    .filter(Boolean)
    .sort()
    .at(-1);
  if (!lastTouch) return true;
  const age = daysSince(lastTouch, now);
  return age !== null && age >= 14;
}
