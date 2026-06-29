import * as db from "./db.js";
import { runNoteFull } from "./runner.js";
let last = 0;
export function startScheduler(tickMs) {
  setInterval(async () => {
    if (Date.now() - last < 2500) return;
    try {
      const due = await db.dueNotesAllUsers();
      if (!due.length) return;
      last = Date.now();
      await runNoteFull(due[0].userId, due[0].id, { auto: true });
    } catch (e) { console.error("[scheduler]", e.message); }
  }, tickMs);
  console.log(`[scheduler] heartbeat every ${tickMs}ms — runs due notes for ALL users, no browser needed`);
}
