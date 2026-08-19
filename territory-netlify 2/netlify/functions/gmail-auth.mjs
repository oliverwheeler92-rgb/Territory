// GET /api/gmail-auth          → start Google OAuth
// GET /api/gmail-auth?code=... → OAuth callback

import {
  exchangeCode,
  fetchUserEmail,
  getTerritoryStore,
  originFrom,
  redirectUri,
  saveGmailTokens,
  GMAIL_SCOPES
} from "../lib/gmail.mjs";

function htmlRedirect(url, message) {
  return new Response(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Territory</title>
<meta http-equiv="refresh" content="0;url=${url}">
<style>body{font-family:system-ui;background:#F5F3EE;color:#1C1A17;padding:48px;text-align:center}</style>
</head><body><p>${message}</p><p><a href="${url}">Continue</a></p></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

export default async function handler(req) {
  const url = new URL(req.url);
  const appOrigin = originFrom(req);
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return htmlRedirect(
      `${appOrigin}/?gmail=setup`,
      "Google OAuth is not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Netlify."
    );
  }

  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  if (error) {
    return htmlRedirect(`${appOrigin}/?gmail=error`, `Google authorization was cancelled (${error}).`);
  }

  if (!code) {
    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.searchParams.set("client_id", clientId);
    auth.searchParams.set("redirect_uri", redirectUri(req));
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set("scope", GMAIL_SCOPES);
    auth.searchParams.set("access_type", "offline");
    auth.searchParams.set("prompt", "consent");
    auth.searchParams.set("include_granted_scopes", "true");
    return Response.redirect(auth.toString(), 302);
  }

  try {
    const tokens = await exchangeCode(code, req);
    const email = await fetchUserEmail(tokens.access_token);
    const store = getTerritoryStore();
    await saveGmailTokens(store, {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expiry: Date.now() + (tokens.expires_in || 3600) * 1000,
      email,
      connected_at: new Date().toISOString(),
      scope: tokens.scope || GMAIL_SCOPES
    });
    return htmlRedirect(`${appOrigin}/?gmail=connected`, "Gmail connected. Returning to Territory…");
  } catch (e) {
    console.error("gmail-auth", e);
    return htmlRedirect(
      `${appOrigin}/?gmail=error`,
      `Could not connect Gmail: ${e.message}`
    );
  }
}

export const config = {
  path: "/api/gmail-auth"
};
