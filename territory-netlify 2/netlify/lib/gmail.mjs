import { getStore } from "@netlify/blobs";
import { parseAddressHeader } from "./gmail-match.mjs";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email"
].join(" ");

export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      ...extra
    }
  });
}

export function cors(req) {
  if (req?.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }
  return null;
}

export function originFrom(req) {
  try {
    return new URL(req.url).origin;
  } catch {
    return process.env.URL || process.env.DEPLOY_PRIME_URL || "";
  }
}

export function redirectUri(req) {
  return process.env.GOOGLE_REDIRECT_URI || `${originFrom(req)}/api/gmail-auth`;
}

export function getTerritoryStore() {
  return getStore("territory");
}

export async function readJson(store, key, fallback) {
  try {
    const raw = await store.get(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function writeJson(store, key, value) {
  await store.set(key, JSON.stringify(value));
}

export async function getGmailTokens(store) {
  return readJson(store, "gmail_tokens", null);
}

export async function saveGmailTokens(store, tokens) {
  await writeJson(store, "gmail_tokens", tokens);
}

export async function exchangeCode(code, req) {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri(req),
    grant_type: "authorization_code"
  });

  const resp = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error_description || data.error || "Token exchange failed");
  }
  return data;
}

async function refreshAccessToken(tokens) {
  const body = new URLSearchParams({
    refresh_token: tokens.refresh_token,
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    grant_type: "refresh_token"
  });

  const resp = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error_description || data.error || "Token refresh failed");
  }
  return data;
}

export async function getValidTokens(store) {
  const tokens = await getGmailTokens(store);
  if (!tokens?.refresh_token) {
    const err = new Error("Gmail is not connected");
    err.status = 401;
    throw err;
  }

  const stillValid = tokens.access_token && tokens.expiry && Date.now() < tokens.expiry - 60_000;
  if (stillValid) return tokens;

  const refreshed = await refreshAccessToken(tokens);
  const next = {
    ...tokens,
    access_token: refreshed.access_token,
    expiry: Date.now() + (refreshed.expires_in || 3600) * 1000,
    refresh_token: refreshed.refresh_token || tokens.refresh_token
  };
  await saveGmailTokens(store, next);
  return next;
}

export async function fetchUserEmail(accessToken) {
  const resp = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const data = await resp.json();
  return data.email || "";
}

export async function gmailFetch(accessToken, path, options = {}) {
  const resp = await fetch(`${GMAIL_API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers || {})
    }
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data.error?.message || `Gmail API ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

export function headerValue(headers = [], name) {
  const hit = headers.find(h => h.name?.toLowerCase() === name.toLowerCase());
  return hit?.value || "";
}

function walkParts(part, acc) {
  if (!part) return acc;
  if (part.mimeType === "text/plain" && part.body?.data && !acc.text) {
    acc.text = decodeBase64Url(part.body.data);
  }
  if (part.mimeType === "text/html" && part.body?.data && !acc.html) {
    acc.html = decodeBase64Url(part.body.data);
  }
  (part.parts || []).forEach(child => walkParts(child, acc));
  return acc;
}

export function decodeBase64Url(data = "") {
  const padded = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64").toString("utf8");
}

export function encodeBase64Url(text) {
  return Buffer.from(text)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function extractBody(payload = {}) {
  const acc = walkParts(payload, { text: "", html: "" });
  if (acc.text) return acc.text.trim();
  if (acc.html) {
    return acc.html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  return "";
}

export function messageToOutreach(msg, { userEmail, match }) {
  const headers = msg.payload?.headers || [];
  const fromHeader = headerValue(headers, "From");
  const toHeader = headerValue(headers, "To");
  const ccHeader = headerValue(headers, "Cc");
  const from = parseAddressHeader(fromHeader)[0] || "";
  const to = parseAddressHeader(toHeader);
  const cc = parseAddressHeader(ccHeader);
  const dateHeader = headerValue(headers, "Date");
  const internalDate = msg.internalDate ? new Date(Number(msg.internalDate)).toISOString() : null;
  const parsedDate = dateHeader ? new Date(dateHeader) : null;
  const date = internalDate || (parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : new Date().toISOString());
  const direction = from.toLowerCase() === (userEmail || "").toLowerCase() ? "sent" : "received";
  const labelIds = msg.labelIds || [];

  return {
    id: msg.id,
    threadId: msg.threadId,
    accountId: match?.account?.id || null,
    accountName: match?.account?.name || null,
    matchedBy: match?.matchedBy || null,
    unmatched: !match?.account,
    direction,
    from,
    fromName: fromHeader,
    to,
    cc,
    subject: headerValue(headers, "Subject") || "(no subject)",
    snippet: (msg.snippet || "").replace(/\s+/g, " ").trim(),
    date,
    unread: labelIds.includes("UNREAD"),
    gmailUrl: `https://mail.google.com/mail/u/0/#all/${msg.threadId}`,
    source: "gmail"
  };
}

export function rfc2822Message({ from, to, cc, subject, body, inReplyTo, references }) {
  const toList = Array.isArray(to) ? to.join(", ") : to;
  const lines = [
    `From: ${from}`,
    `To: ${toList}`,
    cc ? `Cc: ${Array.isArray(cc) ? cc.join(", ") : cc}` : null,
    `Subject: ${subject}`,
    inReplyTo ? `In-Reply-To: ${inReplyTo}` : null,
    references ? `References: ${references}` : null,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    body || ""
  ].filter(line => line !== null);
  return lines.join("\r\n");
}
