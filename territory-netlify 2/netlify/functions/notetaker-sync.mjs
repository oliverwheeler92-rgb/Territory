// netlify/functions/notetaker-sync.mjs
// Runs every morning at 8am AEST (23:00 UTC)
// Fetches latest meetings from monday.com Notetaker, processes with Claude,
// and stores results in Netlify Blob Storage for the app to read.

import { getStore } from "@netlify/blobs";

const MONDAY_API_URL = "https://api.monday.com/v2";
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";

const MY_OWNERS = ["oliver wheeler", "oliver", "ollie", "401 syd", "402 syd"];
const SKIP_TITLES = ["blitz day", "all-in monthly", "lunchtime legends", "breakfast of champions", "eom -", "crm 2026 gtm"];

function isMyOwner(owner = "") {
  return MY_OWNERS.some(m => owner.toLowerCase().includes(m));
}

function shouldSkip(title = "") {
  return SKIP_TITLES.some(s => title.toLowerCase().includes(s));
}

function getExternalParticipants(participants = []) {
  const skipDomains = ["monday.com", "resource.calendar", "gong.io", "workperfect.io", "adaptivepace.com", "gaco.com.au", "fruitionservices.io", "gro3.com"];
  return participants
    .map(p => p.email)
    .filter(e => !skipDomains.some(d => e.includes(d)));
}

async function fetchNotetakerMeetings(mondayToken) {
  const query = `
    query {
      notetaker_meetings(limit: 30, access: OWN) {
        id
        title
        start_time
        end_time
        meeting_link
        participants { email }
        summary
        action_items {
          id
          content
          owner
          is_completed
        }
      }
    }
  `;

  const resp = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": mondayToken,
      "API-Version": "2024-01"
    },
    body: JSON.stringify({ query })
  });

  const data = await resp.json();
  return data?.data?.notetaker_meetings || [];
}

async function processMeetingWithClaude(meeting, accountNames, anthropicKey) {
  const external = getExternalParticipants(meeting.participants || []);
  const myActions = (meeting.action_items || []).filter(a => isMyOwner(a.owner));

  const prompt = `You are analysing a sales meeting for Oliver Wheeler, Account Executive at monday.com (APJ territory).

Meeting: "${meeting.title}"
Participants (external): ${external.join(", ") || "internal only"}
My action items: ${myActions.map(a => `- ${a.content}`).join("\n") || "none"}
Summary: ${(meeting.summary || "").slice(0, 600)}

Known accounts: ${accountNames.join(", ")}

Return ONLY valid JSON, no markdown:
{
  "account_match": "exact account name from the list, or null",
  "meeting_type": "one of: Discovery, Demo, Renewal, QBR, Workshop, Outreach, Follow-up, Internal",
  "tags": ["max 4 tags from: renewal, expansion, discovery, at-risk, urgent, licensing, overage, re-engage, follow-up, champion, proposal, enablement"],
  "clean_summary": "2-3 sentence plain English summary of what was discussed and decided",
  "my_actions": ["action items for Oliver as short task strings"]
}`;

  try {
    const resp = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1000,
        system: "Return only valid JSON, no preamble, no markdown fences.",
        messages: [{ role: "user", content: prompt }]
      })
    });
    const data = await resp.json();
    const text = (data.content?.[0]?.text || "{}").replace(/```json|```/g, "").trim();
    return JSON.parse(text);
  } catch {
    return {
      account_match: null,
      meeting_type: "Follow-up",
      tags: [],
      clean_summary: (meeting.summary || "").slice(0, 300),
      my_actions: myActions.map(a => a.content)
    };
  }
}

export default async function handler() {
  const mondayToken = process.env.MONDAY_API_TOKEN;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  if (!mondayToken || !anthropicKey) {
    console.error("Missing MONDAY_API_TOKEN or ANTHROPIC_API_KEY");
    return;
  }

  const store = getStore("territory");

  // Load current accounts to help with matching
  let accounts = [];
  try {
    const raw = await store.get("accounts");
    accounts = raw ? JSON.parse(raw) : [];
  } catch { accounts = []; }
  const accountNames = accounts.map(a => a.name);

  // Load already-imported IDs to skip reprocessing
  let importedIds = [];
  try {
    const raw = await store.get("imported_ids");
    importedIds = raw ? JSON.parse(raw) : [];
  } catch { importedIds = []; }

  // Fetch meetings
  console.log("Fetching Notetaker meetings...");
  const meetings = await fetchNotetakerMeetings(mondayToken);
  console.log(`Got ${meetings.length} meetings`);

  // Filter to new, non-internal meetings
  const toProcess = meetings.filter(m =>
    !importedIds.includes(m.id) &&
    !shouldSkip(m.title) &&
    getExternalParticipants(m.participants || []).length > 0
  );

  console.log(`Processing ${toProcess.length} new meetings...`);

  const processed = [];
  for (const m of toProcess) {
    const result = await processMeetingWithClaude(m, accountNames, anthropicKey);
    const external = getExternalParticipants(m.participants || []);
    processed.push({
      id: m.id,
      title: m.title,
      account: result.account_match,
      date: m.start_time?.split("T")[0] || new Date().toISOString().split("T")[0],
      type: result.meeting_type,
      attendees: external.map(e => e.split("@")[0]).join(", "),
      summary: result.clean_summary,
      my_actions: result.my_actions || [],
      tags: result.tags || [],
      link: m.meeting_link
    });
  }

  // Load existing pending meetings and merge
  let existing = [];
  try {
    const raw = await store.get("pending_meetings");
    existing = raw ? JSON.parse(raw) : [];
  } catch { existing = []; }

  // Add new ones to front, deduplicate by id
  const existingIds = new Set(existing.map(m => m.id));
  const cutoff = Date.now() - 30 * 86400000;
  const merged = [
    ...processed.filter(m => !existingIds.has(m.id)),
    ...existing
  ]
    .filter(m => {
      const ts = new Date(m.date).getTime();
      return Number.isNaN(ts) || ts >= cutoff;
    })
    .slice(0, 50);

  await store.set("pending_meetings", JSON.stringify(merged));
  await store.set("sync_log", JSON.stringify({
    last_sync: new Date().toISOString(),
    meetings_found: meetings.length,
    new_processed: processed.length,
    pending_count: merged.length
  }));

  console.log(`Sync complete. ${processed.length} new meetings processed.`);
}

export const config = {
  schedule: "0 23 * * *"
};
