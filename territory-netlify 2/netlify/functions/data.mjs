// netlify/functions/data.mjs
// Read/write API for the territory app.
// GET  /api/data?key=accounts        → returns stored JSON
// POST /api/data  { key, value }     → stores JSON

import { getStore } from "@netlify/blobs";

export default async function handler(req) {
  const store = getStore("territory");

  if (req.method === "GET") {
    const url = new URL(req.url);
    const key = url.searchParams.get("key");
    if (!key) return new Response("Missing key", { status: 400 });

    try {
      const value = await store.get(key);
      return new Response(value || "null", {
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
      });
    } catch {
      return new Response("null", {
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
      });
    }
  }

  if (req.method === "POST") {
    try {
      const body = await req.json();
      const { key, value } = body;
      if (!key) return new Response("Missing key", { status: 400 });
      await store.set(key, typeof value === "string" ? value : JSON.stringify(value));
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), {
        status: 500,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
      });
    }
  }

  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }

  return new Response("Method not allowed", { status: 405 });
}

export const config = {
  path: "/api/data"
};
