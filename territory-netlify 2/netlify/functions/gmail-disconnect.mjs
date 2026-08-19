import { cors, getGmailTokens, getTerritoryStore, json } from "../lib/gmail.mjs";

export default async function handler(req) {
  const preflight = cors(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const store = getTerritoryStore();
  const tokens = await getGmailTokens(store);

  if (tokens?.access_token) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokens.access_token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" }
      });
    } catch {
      // still drop local tokens
    }
  }

  await store.set("gmail_tokens", "null");
  return json({ ok: true, connected: false });
}

export const config = {
  path: "/api/gmail-disconnect"
};
