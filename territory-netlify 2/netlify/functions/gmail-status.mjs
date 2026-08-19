import { cors, getGmailTokens, getTerritoryStore, json, readJson } from "../lib/gmail.mjs";

export default async function handler(req) {
  const preflight = cors(req);
  if (preflight) return preflight;

  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const store = getTerritoryStore();
  const tokens = await getGmailTokens(store);
  const log = await readJson(store, "gmail_sync_log", null);

  return json({
    configured,
    connected: Boolean(tokens?.refresh_token),
    email: tokens?.email || null,
    connected_at: tokens?.connected_at || null,
    last_sync: log?.last_sync || null,
    synced_count: log?.synced_count || 0,
    matched_count: log?.matched_count || 0
  });
}

export const config = {
  path: "/api/gmail-status"
};
