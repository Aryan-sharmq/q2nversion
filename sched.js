import pg from "pg";
import { randomUUID } from "crypto";
import { SCHED_MS, effMs, computeNextDue } from "./sched.js";

/* One pool. Real Supabase Postgres via DATABASE_URL, or pg-mem for offline tests. */
let pool = null;
export async function initDb() {
  if (pool) return pool;
  if (process.env.QUILL_TEST_MEM === "1") {
    const { newDb } = await import("pg-mem");
    const mem = newDb();
    const adapter = mem.adapters.createPg();
    pool = new adapter.Pool();
    await pool.query(TEST_SCHEMA);
    console.log("[db] using in-memory Postgres (test mode)");
  } else {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL && /supabase|render|amazonaws/i.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
    console.log("[db] connected to Postgres");
  }
  return pool;
}
const q = (text, params) => pool.query(text, params);

/* ── row mappers ── */
const rowToNote = (r) => ({
  id: r.id, title: r.title, directive: r.directive, content: r.content,
  agentic: r.agentic, useWeb: r.use_web, useContext: r.use_context,
  schedule: r.schedule, then: r.then_id || "", length: r.length,
  status: r.status, nextDue: r.next_due == null ? null : Number(r.next_due),
  runs: r.runs ? (typeof r.runs === "string" ? JSON.parse(r.runs) : r.runs) : [],
  createdAt: r.created_at,
});
const rowToSettings = (r) => ({
  theme: r.theme, accent: r.accent, serif: r.serif, fontSize: r.font_size,
  newNoteAgentic: r.new_note_agentic, defaultSchedule: r.default_schedule,
  autopilot: r.autopilot, clockSpeed: r.clock_speed,
});
const DEFAULT_SETTINGS = { theme: "daylight", accent: "cobalt", serif: "iowan", fontSize: 17, newNoteAgentic: false, defaultSchedule: "manual", autopilot: false, clockSpeed: "real" };
const stampNow = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/* ── first-touch seed: a new user gets a starter desk ── */
export async function ensureUser(userId) {
  const s = await q(`select user_id from user_settings where user_id=$1`, [userId]);
  if (s.rowCount) return;
  await q(
    `insert into user_settings (user_id, theme, accent, serif, font_size, new_note_agentic, default_schedule, autopilot, clock_speed, punch_seq)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,0)`,
    [userId, DEFAULT_SETTINGS.theme, DEFAULT_SETTINGS.accent, DEFAULT_SETTINGS.serif, DEFAULT_SETTINGS.fontSize, false, "manual", false, "real"]
  );
  const seeds = [
    { title: "Morning Briefing", directive: "Search the web for the 4 most important AI / tech stories today. Each as one punchy line. End with one thing worth watching.", agentic: true, useWeb: true, schedule: "daily" },
    { title: "Weekly Reflection", directive: "Read my other notes and their latest results below. Ask me 3 sharp reflection questions I seem to be avoiding. Be direct, not generic.", agentic: true, useContext: true, schedule: "weekly" },
    { title: "Idea Sharpener", directive: "Take the rough idea in this note. Give me the core in one line, the biggest flaw, and the strongest version of it.", content: "A notes app where every note is a small program — you write what you want in plain English and the note runs itself on a schedule.", agentic: true, schedule: "manual" },
    { title: "Reading list", content: "A still note. Plain ink, no job to do.\n\n— Gödel, Escher, Bach\n— Thinking in Systems" },
  ];
  const base = Date.now();
  for (let i = 0; i < seeds.length; i++) {
    // stagger created_at so the briefing (first) is newest and sorts to the top
    await insertNote(userId, fill(seeds[i]), "real", new Date(base + (seeds.length - i)));
  }
}

const fill = (n) => ({
  title: "Untitled", directive: "", content: "", agentic: false, useWeb: false, useContext: false,
  schedule: "manual", then: "", length: "medium", status: "idle", runs: [], ...n,
});
async function insertNote(userId, n, clockSpeed, createdAt = new Date()) {
  const id = randomUUID();
  const nextDue = computeNextDue(n, clockSpeed);
  await q(
    `insert into notes (id,user_id,title,directive,content,agentic,use_web,use_context,schedule,then_id,length,status,next_due,runs,created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [id, userId, n.title, n.directive, n.content, !!n.agentic, !!n.useWeb, !!n.useContext, n.schedule, n.then || null, n.length, n.status || "idle", nextDue, JSON.stringify(n.runs || []), createdAt.toISOString()]
  );
  return id;
}

/* ── reads ── */
export async function getSettings(userId) {
  const r = await q(`select * from user_settings where user_id=$1`, [userId]);
  return r.rowCount ? rowToSettings(r.rows[0]) : { ...DEFAULT_SETTINGS };
}
export async function listNotes(userId) {
  const r = await q(`select * from notes where user_id=$1 order by created_at desc`, [userId]);
  return r.rows.map(rowToNote);
}
export async function getNote(userId, id) {
  const r = await q(`select * from notes where user_id=$1 and id=$2`, [userId, id]);
  return r.rowCount ? rowToNote(r.rows[0]) : null;
}
export async function getState(userId) {
  await ensureUser(userId);
  return { notes: await listNotes(userId), settings: await getSettings(userId) };
}

/* ── note mutations (all scoped by user_id) ── */
const TEMPLATES = (settings) => ({
  blank: { title: "Untitled", agentic: !!settings.newNoteAgentic, schedule: settings.defaultSchedule || "manual" },
  briefing: { title: "Morning Briefing", directive: "Search the web for the 4 most important AI / tech stories today. Each as one punchy line. End with one thing worth watching.", agentic: true, useWeb: true, schedule: "daily" },
  reflection: { title: "Weekly Reflection", directive: "Read my other notes and their latest results below. Ask me 3 sharp reflection questions I seem to be avoiding. Be direct, not generic.", agentic: true, useContext: true, schedule: "weekly" },
  sharpener: { title: "Idea Sharpener", directive: "Take the rough idea in this note. Give me the core in one line, the biggest flaw, and the strongest version of it.", agentic: true, schedule: "manual" },
  digest: { title: "Daily Digest", directive: "Read the latest results from my other agentic notes below. Weave them into one tight 5-line digest of what matters today. No fluff.", agentic: true, useContext: true, schedule: "daily" },
});
export async function createNote(userId, { template, note } = {}) {
  const settings = await getSettings(userId);
  const base = note && typeof note === "object" ? note : (TEMPLATES(settings)[template] || TEMPLATES(settings).blank);
  const id = await insertNote(userId, fill({ ...base, runs: Array.isArray(base.runs) ? base.runs : [], status: "idle" }), settings.clockSpeed);
  return getNote(userId, id);
}
export async function duplicateNote(userId, id) {
  const src = await getNote(userId, id); if (!src) return null;
  const settings = await getSettings(userId);
  const nid = await insertNote(userId, fill({ ...src, title: `${src.title || "Untitled"} copy`, runs: [], status: "idle" }), settings.clockSpeed);
  return getNote(userId, nid);
}
const USER_COLS = { title: "title", directive: "directive", content: "content", agentic: "agentic", useWeb: "use_web", useContext: "use_context", schedule: "schedule", then: "then_id", length: "length" };
export async function patchNote(userId, id, fields) {
  const cur = await getNote(userId, id); if (!cur) return null;
  const sets = [], vals = [];
  let i = 1;
  for (const [k, col] of Object.entries(USER_COLS)) {
    if (k in fields) { sets.push(`${col}=$${i++}`); vals.push(k === "then" ? (fields[k] || null) : fields[k]); }
  }
  if ("schedule" in fields || "agentic" in fields) {
    const settings = await getSettings(userId);
    const merged = { ...cur, ...fields };
    sets.push(`next_due=$${i++}`); vals.push(computeNextDue(merged, settings.clockSpeed));
  }
  if (!sets.length) return cur;
  vals.push(userId, id);
  await q(`update notes set ${sets.join(", ")} where user_id=$${i++} and id=$${i++}`, vals);
  return getNote(userId, id);
}
export async function deleteNote(userId, id) {
  const r = await q(`delete from notes where user_id=$1 and id=$2`, [userId, id]);
  return r.rowCount > 0;
}

/* ── run lifecycle ── */
export async function startRun(userId, id, auto) {
  const note = await getNote(userId, id); if (!note) return null;
  const s = await q(`update user_settings set punch_seq = punch_seq + 1 where user_id=$1 returning punch_seq`, [userId]);
  const serial = s.rows[0].punch_seq;
  const runId = randomUUID();
  const runs = [{ id: runId, serial, at: stampNow(), status: "pending", auto: !!auto }, ...note.runs];
  await q(`update notes set status='working', runs=$1 where user_id=$2 and id=$3`, [JSON.stringify(runs), userId, id]);
  return { runId, serial };
}
export async function settleRun(userId, id, runId, fields) {
  const note = await getNote(userId, id); if (!note) return null;
  const settings = await getSettings(userId);
  const runs = note.runs.map((r) => (r.id === runId ? { ...r, ...fields, at: stampNow() } : r));
  const status = fields.status === "error" ? "error" : "done";
  const nextDue = computeNextDue(note, settings.clockSpeed);
  await q(`update notes set status=$1, next_due=$2, runs=$3 where user_id=$4 and id=$5`, [status, nextDue, JSON.stringify(runs), userId, id]);
  return getNote(userId, id);
}

/* ── settings ── */
const SET_COLS = { theme: "theme", accent: "accent", serif: "serif", fontSize: "font_size", newNoteAgentic: "new_note_agentic", defaultSchedule: "default_schedule", autopilot: "autopilot", clockSpeed: "clock_speed" };
export async function patchSettings(userId, fields) {
  await ensureUser(userId);
  const cur = await getSettings(userId);
  const sets = [], vals = [];
  let i = 1;
  for (const [k, col] of Object.entries(SET_COLS)) if (k in fields) { sets.push(`${col}=$${i++}`); vals.push(fields[k]); }
  if (sets.length) { vals.push(userId); await q(`update user_settings set ${sets.join(", ")} where user_id=$${i++}`, vals); }
  // rebase schedules if speed changed or autopilot turned on
  const speedChanged = "clockSpeed" in fields && fields.clockSpeed !== cur.clockSpeed;
  const turnedOn = "autopilot" in fields && fields.autopilot && !cur.autopilot;
  if (speedChanged || turnedOn) {
    const speed = fields.clockSpeed || cur.clockSpeed; const now = Date.now();
    const notes = await listNotes(userId);
    for (const n of notes) if (n.agentic && SCHED_MS[n.schedule]) await q(`update notes set next_due=$1 where user_id=$2 and id=$3`, [now + effMs(n.schedule, speed), userId, n.id]);
  }
  return getSettings(userId);
}

/* ── import (replace this user's desk) ── */
export async function replaceState(userId, { notes, settings }) {
  await ensureUser(userId);
  if (settings && typeof settings === "object") await patchSettings(userId, { ...settings, autopilot: false });
  if (Array.isArray(notes)) {
    await q(`delete from notes where user_id=$1`, [userId]);
    const s = await getSettings(userId);
    const idMap = {};
    for (const n of notes) idMap[n.id] = randomUUID();
    for (const n of notes) {
      const id = idMap[n.id];
      const note = fill({ ...n, then: n.then && idMap[n.then] ? idMap[n.then] : "", status: "idle", runs: Array.isArray(n.runs) ? n.runs : [] });
      const nextDue = computeNextDue(note, s.clockSpeed);
      await q(
        `insert into notes (id,user_id,title,directive,content,agentic,use_web,use_context,schedule,then_id,length,status,next_due,runs,created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())`,
        [id, userId, note.title, note.directive, note.content, !!note.agentic, !!note.useWeb, !!note.useContext, note.schedule, note.then || null, note.length, "idle", nextDue, JSON.stringify(note.runs)]
      );
    }
  }
  return getState(userId);
}

/* ── scheduler: due notes across ALL users (autopilot on) ── */
export async function dueNotesAllUsers() {
  const now = Date.now();
  const r = await q(
    `select n.id, n.user_id, n.next_due
       from notes n join user_settings s on s.user_id = n.user_id
      where s.autopilot = true and n.agentic = true and n.directive <> ''
        and n.schedule in ('hourly','daily','weekly')
        and n.status <> 'working' and n.next_due is not null and n.next_due <= $1
      order by n.next_due asc`,
    [now]
  );
  return r.rows.map((x) => ({ id: x.id, userId: x.user_id }));
}

const TEST_SCHEMA = `
create table user_settings (
  user_id text primary key, theme text, accent text, serif text, font_size int,
  new_note_agentic boolean, default_schedule text, autopilot boolean, clock_speed text, punch_seq int default 0
);
create table notes (
  id text primary key, user_id text not null, title text, directive text, content text,
  agentic boolean, use_web boolean, use_context boolean, schedule text, then_id text, length text,
  status text, next_due bigint, runs text, created_at timestamptz default now()
);`;
