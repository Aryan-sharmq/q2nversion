import * as db from "./db.js";
import { runNote } from "./anthropic.js";

export async function runNoteFull(userId, id, opts = {}) {
  const note = await db.getNote(userId, id);
  if (!note || !note.agentic || !(note.directive || "").trim()) return note;
  if (note.status === "working") return note;
  const started = await db.startRun(userId, id, opts.auto); if (!started) return note;

  const all = await db.listNotes(userId);
  const others = all.filter((n) => n.id !== id && ((n.content || "").trim() || n.runs.length))
    .map((n) => { const lastOk = n.runs.find((r) => r.status === "done" && r.ok); return { title: n.title, content: (n.content || "").trim(), latest: lastOk ? lastOk.body : "" }; });

  let ok = false;
  try { const text = await runNote(note, others); ok = !!text; await db.settleRun(userId, id, started.runId, { status: "done", ok, body: text || "Returned nothing. Make the directive sharper and run again." }); }
  catch (e) { await db.settleRun(userId, id, started.runId, { status: "error", ok: false, body: `Couldn't reach the model. ${e.message || ""}`.trim() }); }

  if (ok && note.then) {
    const visited = opts.chain || new Set(); const depth = opts.depth || 0;
    const tgt = await db.getNote(userId, note.then);
    if (tgt && tgt.agentic && (tgt.directive || "").trim() && !visited.has(tgt.id) && depth < 4 && tgt.status !== "working") {
      const nv = new Set(visited); nv.add(note.id);
      setTimeout(() => runNoteFull(userId, tgt.id, { auto: true, chain: nv, depth: depth + 1 }), 300);
    }
  }
  return db.getNote(userId, id);
}
export async function runAllDue(userId) {
  const now = Date.now();
  const due = (await db.listNotes(userId)).filter((n) => n.agentic && (n.directive || "").trim() && ["hourly", "daily", "weekly"].includes(n.schedule) && (n.nextDue == null || n.nextDue <= now));
  let c = 0; for (const n of due) { await runNoteFull(userId, n.id, { auto: false }); c++; } return c;
}
