// netlify/functions/ai-summary.mjs
// POST /api/ai-summary  { account, meetings, tasks, opps }
// Returns AI-generated account summary and next steps

export default async function handler(req) {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!anthropicKey) {
    return new Response(JSON.stringify({ error: "Missing API key" }), { status: 500 });
  }

  try {
    const { account, meetings, tasks, opps } = await req.json();

    const context = `Account: ${account.name}
Stage: ${account.stage} | Tier: ${account.tier} | Industry: ${account.industry}
ARR: ${account.arr ? "$" + Number(account.arr).toLocaleString() : "unknown"} | Renewal: ${account.renewal || "unknown"}
Account notes: ${account.notes || "none"}
Recent meetings (${meetings.length}): ${meetings.slice(0, 5).map(m => `${m.date}: ${m.title} — ${(m.notes || m.summary || "").slice(0, 150)}`).join("\n")}
Open opportunities: ${opps.map(o => `${o.name} (${o.stage}, close ${o.close})`).join(", ") || "none"}
Open tasks: ${tasks.filter(t => !t.done).map(t => t.title).join(", ") || "none"}`;

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        system: "You are a sales intelligence assistant for an Account Executive at monday.com covering APJ. Given account data, provide a crisp 2-3 sentence summary of the current situation and 2-3 specific suggested next steps. Format: summary paragraph, then next steps starting with →. Be specific and actionable. No preamble.",
        messages: [{ role: "user", content: context }]
      })
    });

    const data = await resp.json();
    const text = data.content?.[0]?.text || "Unable to generate summary.";

    return new Response(JSON.stringify({ summary: text }), {
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
    });
  }
}

export const config = {
  path: "/api/ai-summary"
};
