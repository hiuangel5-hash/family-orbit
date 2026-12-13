"use strict";
// Quick self-check of the reminder timing logic:  npm test
const assert = require("assert");
const { actKey, pausedBy, zonedToEpoch, dateKeyInTz, dueReminders, recipientTokens } = require("./send-reminders.js");
const TZ = "Europe/Paris";

// Winter (UTC+1) and summer (UTC+2) conversions
assert.strictEqual(new Date(zonedToEpoch("2026-12-12", "18:30", TZ)).toISOString(), "2026-12-12T17:30:00.000Z");
assert.strictEqual(new Date(zonedToEpoch("2026-07-01", "18:30", TZ)).toISOString(), "2026-07-01T16:30:00.000Z");
// DST switch days (2026-03-29 spring forward, 2026-10-25 fall back)
assert.strictEqual(new Date(zonedToEpoch("2026-03-29", "09:00", TZ)).toISOString(), "2026-03-29T07:00:00.000Z");
assert.strictEqual(new Date(zonedToEpoch("2026-10-25", "09:00", TZ)).toISOString(), "2026-10-25T08:00:00.000Z");
// Date key in zone: 23:30 UTC is already the next day in Paris
assert.strictEqual(dateKeyInTz(Date.parse("2026-12-12T23:30:00Z"), TZ), "2026-12-13");

const at = (iso) => Date.parse(iso);
const act = (o) => Object.assign({ id: "a1", title: "Piano", status: "planned", date: "2026-12-12", startTime: "18:00",
  reminders: [60, 30, 15], participantIds: ["m1"], sentKeys: [] }, o);
// start 18:00 Paris = 17:00Z

// 1) too early -> nothing
assert.strictEqual(dueReminders([act()], at("2026-12-12T15:50:00Z"), TZ).length, 0);
// 2) just after the 60-min mark (16:00Z) -> 60 reminder
let r = dueReminders([act()], at("2026-12-12T16:03:00Z"), TZ);
assert.strictEqual(r.length, 1); assert.ok(r[0].key.endsWith("|60")); assert.strictEqual(r[0].minutesLeft, 57);
// 3) already sent -> nothing
assert.strictEqual(dueReminders([act({ sentKeys: ["2026-12-12T18:00|60"] })], at("2026-12-12T16:03:00Z"), TZ).length, 0);
// 4) delayed run: 60 and 30 both overdue -> only the 30 is sent, the 60 is marked as superseded
r = dueReminders([act()], at("2026-12-12T16:32:00Z"), TZ);
assert.strictEqual(r.length, 1); assert.ok(r[0].key.endsWith("|30")); assert.deepStrictEqual(r[0].supersededKeys, ["2026-12-12T18:00|60"]);
// 5) already started -> nothing
assert.strictEqual(dueReminders([act()], at("2026-12-12T17:01:00Z"), TZ).length, 0);
// 6) too stale (only 60 set, run 40 min after its time) -> recorded, not sent
r = dueReminders([act({ reminders: [60] })], at("2026-12-12T16:40:00Z"), TZ);
assert.strictEqual(r.length, 1); assert.strictEqual(r[0].key, null); assert.strictEqual(r[0].supersededKeys.length, 1);
// 7) rescheduled activity (new time) gets fresh keys even though old ones were sent
r = dueReminders([act({ startTime: "19:00", sentKeys: ["2026-12-12T18:00|60"] })], at("2026-12-12T17:05:00Z"), TZ);
assert.strictEqual(r.length, 1); assert.ok(r[0].key.startsWith("2026-12-12T19:00|"));
// 8) absent / finished / wishlist / no reminders are ignored
[{ outcome: "absent" }, { outcome: "finished" }, { status: "wishlist" }, { reminders: [] }].forEach(o =>
  assert.strictEqual(dueReminders([act(o)], at("2026-12-12T16:10:00Z"), TZ).length, 0));
// 9) just after midnight: activity tomorrow 00:30 with 15-min reminder
r = dueReminders([act({ date: "2026-12-13", startTime: "00:30", reminders: [15] })], at("2026-12-12T23:20:00Z"), TZ);
assert.strictEqual(r.length, 1);

// 10) school break: paused unless ticked as still going on
const brk = [{ startDate: "2026-12-10", endDate: "2026-12-20", continueKeys: [] }];
assert.strictEqual(dueReminders([act()], at("2026-12-12T16:10:00Z"), TZ, brk).length, 0);
brk[0].continueKeys = [actKey(act())];
assert.strictEqual(dueReminders([act()], at("2026-12-12T16:10:00Z"), TZ, brk).length, 1);
// break on other dates has no effect; key ignores case/participant order
assert.strictEqual(dueReminders([act()], at("2026-12-12T16:10:00Z"), TZ, [{ startDate: "2026-12-20", endDate: "2026-12-30", continueKeys: [] }]).length, 1);
assert.strictEqual(actKey(act({ title: " PIANO ", participantIds: ["b","a"] })), actKey(act({ title: "piano", participantIds: ["a","b"] })));

// Recipients
const devices = [{ token: "t-all" }, { token: "t-m1", memberId: "m1" }, { token: "t-m2", memberId: "m2" }, { token: "t-all" }];
assert.deepStrictEqual(recipientTokens(act(), devices), ["t-all", "t-m1"]);
assert.deepStrictEqual(recipientTokens(act({ participantIds: [] }), devices), ["t-all", "t-m1", "t-m2"]);

console.log("All reminder-logic checks passed.");
