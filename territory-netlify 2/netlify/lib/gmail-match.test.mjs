import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAccountIndex,
  classifyDirection,
  isStaleAccount,
  latestInboundNeedsReply,
  matchParticipants,
  normalizeEmail,
  parseAddressHeader
} from "./gmail-match.mjs";

const accounts = [
  {
    id: "a1",
    name: "Betmakers",
    stage: "Active",
    contacts: [{ name: "Chad Jones", email: "chad.jones@betmakers.com", role: "Champion" }]
  },
  {
    id: "a2",
    name: "Freelance",
    stage: "Prospect",
    contacts: [{ name: "Alex", email: "alex@gmail.com", role: "Champion" }]
  }
];

test("normalizeEmail extracts addresses from display names", () => {
  assert.equal(normalizeEmail("Chad Jones <chad.jones@betmakers.com>"), "chad.jones@betmakers.com");
});

test("parseAddressHeader splits multiple recipients", () => {
  assert.deepEqual(
    parseAddressHeader("Chad <chad.jones@betmakers.com>, oliverwh@monday.com"),
    ["chad.jones@betmakers.com", "oliverwh@monday.com"]
  );
});

test("matches account by exact contact email", () => {
  const index = buildAccountIndex(accounts);
  const hit = matchParticipants(["oliverwh@monday.com", "chad.jones@betmakers.com"], index);
  assert.equal(hit.account.id, "a1");
  assert.equal(hit.matchedBy, "email");
});

test("matches company domain but not generic gmail.com", () => {
  const index = buildAccountIndex(accounts);
  const domainHit = matchParticipants(["someone.else@betmakers.com"], index);
  assert.equal(domainHit.account.id, "a1");
  assert.equal(domainHit.matchedBy, "domain");

  const generic = matchParticipants(["other.person@gmail.com"], index);
  assert.equal(generic.account, null);
  assert.equal(generic.unmatched, true);
});

test("skips internal monday.com-only threads", () => {
  const index = buildAccountIndex(accounts);
  const hit = matchParticipants(["oliverwh@monday.com", "teammate@monday.com"], index);
  assert.equal(hit.account, null);
  assert.equal(hit.unmatched, false);
});

test("needs reply when the latest message is inbound", () => {
  const thread = [
    { date: "2026-08-18T10:00:00.000Z", from: "chad.jones@betmakers.com" },
    { date: "2026-08-17T10:00:00.000Z", from: "oliverwh@monday.com" }
  ];
  assert.equal(latestInboundNeedsReply(thread, "oliverwh@monday.com"), true);
  assert.equal(classifyDirection("oliverwh@monday.com", "oliverwh@monday.com"), "sent");
});

test("stale accounts have no touch in 14 days", () => {
  const now = Date.parse("2026-08-19T00:00:00.000Z");
  assert.equal(isStaleAccount({ stage: "Active", lastOutreachAt: "2026-07-01T00:00:00.000Z" }, now), true);
  assert.equal(isStaleAccount({ stage: "Active", lastMeetingAt: "2026-08-18T00:00:00.000Z" }, now), false);
  assert.equal(isStaleAccount({ stage: "Churned" }, now), false);
});
