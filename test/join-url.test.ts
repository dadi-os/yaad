import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeJoinUrl } from "../src/join-url.js";

const MEETING = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22t%22%7d";

test("an https call link is kept as it is", () => {
  assert.equal(normalizeJoinUrl(MEETING), MEETING);
  assert.equal(normalizeJoinUrl("  https://us02web.zoom.us/j/99?pwd=x  "), "https://us02web.zoom.us/j/99?pwd=x");
});

test("a Teams routing endpoint is unwrapped to the meeting it carries", () => {
  const routed = `https://visit.teams.microsoft.com/webrtc-svc/api/route?tid=1&convId=2&JoinWebUrl=${encodeURIComponent(MEETING)}`;
  assert.equal(normalizeJoinUrl(routed), MEETING);
});

test("an Outlook Safe Links redirect is unwrapped to its target", () => {
  const wrapped = `https://nam12.safelinks.protection.outlook.com/?url=${encodeURIComponent("https://meet.google.com/abc-defg-hij")}&data=x`;
  assert.equal(normalizeJoinUrl(wrapped), "https://meet.google.com/abc-defg-hij");
});

test("anything that is not an https link without credentials is refused", () => {
  assert.equal(normalizeJoinUrl("http://zoom.us/j/1"), null);
  assert.equal(normalizeJoinUrl("zoom.us/j/1"), null);
  assert.equal(normalizeJoinUrl("javascript:alert(1)"), null);
  assert.equal(normalizeJoinUrl("https://user:pw@zoom.us/j/1"), null);
  assert.equal(normalizeJoinUrl(""), null);
  assert.equal(normalizeJoinUrl(`https://zoom.us/j/${"1".repeat(2100)}`), null);
});

test("a wrapper that wraps itself endlessly is refused", () => {
  let url = "https://zoom.us/j/1";
  for (let i = 0; i < 6; i += 1) url = `https://x.safelinks.protection.outlook.com/?url=${encodeURIComponent(url)}`;
  assert.equal(normalizeJoinUrl(url), null);
});
