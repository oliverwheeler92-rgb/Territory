// POST/GET /api/gmail-sync — pull recent Gmail threads and match them to accounts.
// Also runs on a schedule (every 4 hours).

import {
  cors,
  getTerritoryStore,
  getValidTokens,
  gmailFetch,
  json,
  messageToOutreach,
  readJson,
  writeJson
} from "../lib/gmail.mjs";
import { buildAccountIndex, isInternalEmail, matchParticipants, parseAddressHeader } from "../lib/gmail-match.mjs";

const MAX_MESSAGES = 80;
const SEARCH_QUERY = "newer_than:30d -category:promotions -category:social -category:forums";

function participantsFromHeaders(headers) {
  const from = parseAddressHeader(headers.find(h => h.name?.toLowerCase() === "from")?.value);
  const to = parseAddressHeader(headers.find(h => h.name?.toLowerCase() === "to")?.value);
  const cc = parseAddressHeader(headers.find(h => h.name?.toLowerCase() === "cc")?.value);
  return [...from, ...to, ...cc];
}

function isExternalThread(participants) {
  return participants.some(email => email && !isInternalEmail(email));
}

async function runSync() {
  const store = getTerritoryStore();
  const tokens = await getValidTokens(store);
  const accounts = await readJson(store, "tw_accounts", []);
  const index = buildAccountIndex(Array.isArray(accounts) ? accounts : []);

  const listed = await gmailFetch(
    tokens.access_token,
    `/messages?maxResults=${MAX_MESSAGES}&q=${encodeURIComponent(SEARCH_QUERY)}`
  );
  const ids = listed.messages || [];

  const existing = await readJson(store, "tw_outreach", []);
  const byId = new Map((Array.isArray(existing) ? existing : []).map(item => [item.id, item]));

  // Re-match previously unmatched Gmail rows when new contacts/accounts appear.
  for (const item of byId.values()) {
    if (item.source !== "gmail" || item.accountId) continue;
    const participants = [item.from, ...(item.to || []), ...(item.cc || [])];
    const match = matchParticipants(participants, index);
    if (match.account) {
      item.accountId = match.account.id;
      item.accountName = match.account.name;
      item.matchedBy = match.matchedBy;
      item.unmatched = false;
    }
  }

  let matched = 0;
  let imported = 0;

  for (const { id } of ids) {
    if (byId.has(id) && byId.get(id).source === "gmail") continue;

    const msg = await gmailFetch(tokens.access_token, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date`);
    const participants = participantsFromHeaders(msg.payload?.headers || []);
    if (!isExternalThread(participants)) continue;

    const match = matchParticipants(participants, index);
    const outreach = messageToOutreach(msg, { userEmail: tokens.email, match });
    const previous = byId.get(id);
    if (previous?.accountId && outreach.unmatched) {
      outreach.accountId = previous.accountId;
      outreach.accountName = previous.accountName;
      outreach.matchedBy = previous.matchedBy || "manual";
      outreach.unmatched = false;
    }
    byId.set(id, outreach);
    imported += 1;
    if (outreach.accountId) matched += 1;
  }

  const cutoff = Date.now() - 30 * 86400000;
  const merged = [...byId.values()]
    .filter(item => {
      const ts = new Date(item.date).getTime();
      return Number.isNaN(ts) || ts >= cutoff;
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 400);

  await writeJson(store, "tw_outreach", merged);
  await writeJson(store, "gmail_sync_log", {
    last_sync: new Date().toISOString(),
    listed: ids.length,
    synced_count: imported,
    matched_count: matched,
    total: merged.length,
    email: tokens.email
  });

  return {
    ok: true,
    email: tokens.email,
    listed: ids.length,
    synced_count: imported,
    matched_count: matched,
    total: merged.length,
    outreach: merged
  };
}

export default async function handler(req) {
  const preflight = cors(req);
  if (preflight) return preflight;

  try {
    const result = await runSync();
    return json(result);
  } catch (e) {
    console.error("gmail-sync", e);
    return json({ error: e.message }, e.status || 500);
  }
}

export const config = {
  path: "/api/gmail-sync",
  schedule: "0 */4 * * *"
};
