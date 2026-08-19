import { cors, extractBody, getTerritoryStore, getValidTokens, gmailFetch, headerValue, json } from "../lib/gmail.mjs";

export default async function handler(req) {
  const preflight = cors(req);
  if (preflight) return preflight;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return json({ error: "Missing id" }, 400);

  try {
    const store = getTerritoryStore();
    const tokens = await getValidTokens(store);
    const msg = await gmailFetch(tokens.access_token, `/messages/${encodeURIComponent(id)}?format=full`);
    const headers = msg.payload?.headers || [];

    return json({
      id: msg.id,
      threadId: msg.threadId,
      subject: headerValue(headers, "Subject"),
      from: headerValue(headers, "From"),
      to: headerValue(headers, "To"),
      date: headerValue(headers, "Date"),
      snippet: msg.snippet || "",
      body: extractBody(msg.payload).slice(0, 8000),
      gmailUrl: `https://mail.google.com/mail/u/0/#all/${msg.threadId}`
    });
  } catch (e) {
    return json({ error: e.message }, e.status || 500);
  }
}

export const config = {
  path: "/api/gmail-message"
};
