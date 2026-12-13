"use strict";
/*
 * Sends push reminders for Family Orbit activities.
 * Run on a schedule by .github/workflows/reminders.yml (every ~5 minutes).
 *
 * For every planned activity that starts within the next hour and has reminders
 * (60/45/30/15 min), it sends one push to the registered devices and records the
 * reminder in the activity's `sentKeys` array so it is never sent twice.
 *
 * Environment:
 *   FIREBASE_SERVICE_ACCOUNT  JSON of a Firebase service-account key (GitHub secret)
 *   TZ_NAME                   IANA timezone of the activity times (default Europe/Paris)
 *   APP_URL                   page opened when a notification is tapped
 *   DRY_RUN=1                 print what would be sent, change nothing
 */

const GRACE_MIN = 30;   // a reminder is still sent up to 30 min after its ideal time (GitHub cron can lag)
const DEFAULT_TZ = "Europe/Paris";
const DEFAULT_URL = "https://hiuangel5-hash.github.io/family-orbit/";

// ---------- time helpers (activities store local date "YYYY-MM-DD" + time "HH:MM") ----------
function tzOffsetMs(epochMs, tz){
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
  const p = {};
  f.formatToParts(new Date(Math.floor(epochMs / 1000) * 1000)).forEach(x => { p[x.type] = x.value; });
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}
// "2026-12-12" + "18:30" in timezone tz  ->  epoch ms
function zonedToEpoch(dateStr, timeStr, tz){
  const d = dateStr.split("-").map(Number);
  const t = timeStr.split(":").map(Number);
  const guess = Date.UTC(d[0], d[1] - 1, d[2], t[0], t[1] || 0, 0);
  let epoch = guess - tzOffsetMs(guess, tz);
  epoch = guess - tzOffsetMs(epoch, tz);   // second pass handles DST boundaries
  return epoch;
}
function dateKeyInTz(epochMs, tz){
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(epochMs));
}

// ---------- school breaks (same rule as the app: paused unless ticked as 'still going on') ----------
function actKey(a){ return (a.title || "").trim().toLowerCase() + "|" + (a.participantIds || []).slice().sort().join(","); }
function pausedBy(a, breaks){
  const k = actKey(a);
  return (breaks || []).find(b => b.startDate && b.endDate && b.startDate <= a.date && a.date <= b.endDate && (b.continueKeys || []).indexOf(k) < 0) || null;
}

// ---------- decide which reminders to send ----------
/**
 * Returns [{activity, key, minutesLeft, supersededKeys}] — at most one push per activity per run.
 * If several reminder times are overdue at once (e.g. a delayed run), only the most recent one is
 * sent, and the others are recorded as sent so they don't fire later.
 */
function dueReminders(activities, nowMs, tz, breaks){
  const out = [];
  activities.forEach(a => {
    if (a.status !== "planned" || !a.date || !a.startTime) return;
    if (a.outcome === "absent" || a.outcome === "finished") return;
    if (pausedBy(a, breaks)) return;                      // school break: activity is paused
    if (!Array.isArray(a.reminders) || !a.reminders.length) return;
    const startMs = zonedToEpoch(a.date, a.startTime, tz);
    if (!(nowMs < startMs)) return;                       // already started
    const sent = new Set(a.sentKeys || []);
    const due = [];
    a.reminders.forEach(off => {
      const key = a.date + "T" + a.startTime + "|" + off;
      if (sent.has(key)) return;
      const triggerMs = startMs - off * 60000;
      if (triggerMs <= nowMs) due.push({ off: off, key: key, lateMin: (nowMs - triggerMs) / 60000 });
    });
    if (!due.length) return;
    due.sort((x, y) => x.off - y.off);                    // smallest offset = latest trigger = most relevant
    const pick = due[0];
    const superseded = due.slice(1).map(x => x.key);
    if (pick.lateMin > GRACE_MIN){                        // too stale to be useful: just record, don't send
      out.push({ activity: a, key: null, minutesLeft: 0, supersededKeys: due.map(x => x.key) });
      return;
    }
    out.push({
      activity: a, key: pick.key,
      minutesLeft: Math.max(1, Math.round((startMs - nowMs) / 60000)),
      supersededKeys: superseded
    });
  });
  return out;
}

function recipientTokens(activity, devices){
  const parts = activity.participantIds || [];
  const tokens = [];
  devices.forEach(d => {
    if (!d.token) return;
    if (!d.memberId || parts.length === 0 || parts.indexOf(d.memberId) !== -1) tokens.push(d.token);
  });
  return Array.from(new Set(tokens));
}

function buildMessage(activity, minutesLeft, appUrl){
  const bits = [];
  bits.push("Starts in " + minutesLeft + " min (" + activity.startTime + ")");
  if (activity.location) bits.push(activity.location);
  let body = bits.join(" · ");
  if (activity.remarks) body += "\nBring: " + activity.remarks;
  return {
    notification: { title: "⏰ " + activity.title, body: body },
    webpush: {
      notification: { tag: activity.id + "|" + activity.date + "T" + activity.startTime, icon: appUrl + "icon-192.png" },
      fcmOptions: { link: appUrl }
    }
  };
}

// ---------- main ----------
async function main(){
  const admin = require("firebase-admin");
  const tz = process.env.TZ_NAME || DEFAULT_TZ;
  const appUrl = process.env.APP_URL || DEFAULT_URL;
  const dry = process.env.DRY_RUN === "1";

  if (!process.env.FIREBASE_SERVICE_ACCOUNT){
    console.error("FIREBASE_SERVICE_ACCOUNT is not set. Add it as a GitHub Actions secret (see SETUP-REMINDERS.md).");
    process.exit(1);
  }
  let creds;
  try { creds = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); }
  catch (e){ console.error("FIREBASE_SERVICE_ACCOUNT is not valid JSON — paste the whole key file contents."); process.exit(1); }

  admin.initializeApp({ credential: admin.credential.cert(creds) });
  const db = admin.firestore();

  const nowMs = Date.now();
  const today = dateKeyInTz(nowMs, tz);
  const tomorrow = dateKeyInTz(nowMs + 24 * 3600 * 1000, tz);
  console.log("Now " + new Date(nowMs).toISOString() + " | tz " + tz + " | looking at " + today + " .. " + tomorrow + (dry ? " | DRY RUN" : ""));

  const snap = await db.collection("activities").where("date", ">=", today).where("date", "<=", tomorrow).get();
  const activities = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  const breaks = (await db.collection("breaks").get()).docs.map(d => d.data());
  const due = dueReminders(activities, nowMs, tz, breaks);
  console.log(activities.length + " activities in range, " + due.length + " with a reminder due.");
  if (!due.length) return;

  const devSnap = await db.collection("devices").get();
  const devices = devSnap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  console.log(devices.length + " registered devices.");

  for (const item of due){
    const a = item.activity;
    const allKeys = (item.key ? [item.key] : []).concat(item.supersededKeys);
    if (!item.key){ console.log("Skipping stale reminder(s) for \"" + a.title + "\"."); }
    const tokens = item.key ? recipientTokens(a, devices) : [];
    console.log("\"" + a.title + "\" " + a.date + " " + a.startTime + " -> " + tokens.length + " device(s), " + item.minutesLeft + " min left");
    if (dry) continue;

    // Record first, send second: a missed reminder is better than a reminder repeated every 5 minutes.
    await db.collection("activities").doc(a.id).update({ sentKeys: admin.firestore.FieldValue.arrayUnion(...allKeys) });
    if (!tokens.length) continue;

    const res = await admin.messaging().sendEachForMulticast(Object.assign({ tokens: tokens }, buildMessage(a, item.minutesLeft, appUrl)));
    console.log("  sent " + res.successCount + ", failed " + res.failureCount);
    const dead = [];
    res.responses.forEach((r, i) => {
      if (r.success) return;
      const code = r.error && r.error.code;
      console.log("  token error: " + code);
      if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") dead.push(tokens[i]);
    });
    for (const d of devices){
      if (dead.indexOf(d.token) !== -1) await db.collection("devices").doc(d.id).delete();   // clean up uninstalled/expired devices
    }
  }
}

module.exports = { actKey, pausedBy, zonedToEpoch, dateKeyInTz, dueReminders, recipientTokens, buildMessage, GRACE_MIN };

if (require.main === module){
  main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
