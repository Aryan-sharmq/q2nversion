export const SCHED_MS = { hourly: 3600e3, daily: 86400e3, weekly: 604800e3 };
export const SPEEDS = { real: 1, fast: 60, demo: 8640 };
export const LEN = { short: 400, medium: 1100, long: 2200 };
export const effMs = (schedule, speedId) => {
  const base = SCHED_MS[schedule];
  if (!base) return Infinity;
  return Math.max(2500, base / (SPEEDS[speedId] || 1));
};
export const computeNextDue = (note, clockSpeed, base = Date.now()) =>
  note.agentic && SCHED_MS[note.schedule] ? base + effMs(note.schedule, clockSpeed) : null;
