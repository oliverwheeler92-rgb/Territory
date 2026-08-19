import {
  cors,
  encodeBase64Url,
  getTerritoryStore,
  getValidTokens,
  gmailFetch,
  json,
  messageToOutreach,
  readJson,
  rfc2822Message,
  writeJson
} from "../lib/gmail.mjs";
import { buildAccountIndex, matchParticipants, normalizeEmail, parseAddressHeader } from "../lib/gmail-match.mjs";

export default async function handler(req) {
  const preflight = cors(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json();
    const to = (body.to || "").trim();
    const subject = (body.subject || "").trim();
    const text = (body.body || "").trim();
    if (!to || !subject || !text) {
      return json({ error: "to, subject, and body are required" }, 400);
    }

    const store = getTerritoryStore();
    const tokens = await getValidTokens(store);
    const rfc = rfc2822Message({
      from: tokens.email,
      to,
      cc: body.cc || "",
      subject,
      body: text,
      inReplyTo: body.inReplyTo || "",
      references: body.references || body.inReplyTo || ""
    });

    const payload = { raw: encodeBase64Url(rfc) };
    if (body.threadId) payload.threadId = body.threadId;

    const sent = await gmailFetch(tokens.access_token, "/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const full = await gmailFetch(
      tokens.access_token,
      `/messages/${sent.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date`
    );

    const accounts = await readJson(store, "tw_accounts", []);
    const index = buildAccountIndex(Array.isArray(accounts) ? accounts : []);
    const participants = [
      ...parseAddressHeader(to),
      ...parseAddressHeader(body.cc || "")
    ];
    let match = matchParticipants(participants, index);
    if (body.accountId) {
      const account = (accounts || []).find(a => a.id === body.accountId);
      if (account) {
        match = {
          account,
          contact: account.contacts?.find(c => normalizeEmail(c.email) === normalizeEmail(to)) || null,
          matchedBy: "manual",
          unmatched: false
        };
      }
    }

    const outreach = messageToOutreach(full, { userEmail: tokens.email, match });
    outreach.direction = "sent";
    outreach.snippet = text.slice(0, 180);

    const existing = await readJson(store, "tw_outreach", []);
    const merged = [outreach, ...(Array.isArray(existing) ? existing.filter(x => x.id !== outreach.id) : [])];
    await writeJson(store, "tw_outreach", merged);

    return json({ ok: true, outreach });
  } catch (e) {
    console.error("gmail-send", e);
    return json({ error: e.message }, e.status || 500);
  }
}

export const config = {
  path: "/api/gmail-send"
};
