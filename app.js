import { LEN } from "./sched.js";
const API = "https://api.anthropic.com/v1/messages";
const MODEL = process.env.MODEL || "claude-sonnet-4-6";
const KEY = () => process.env.ANTHROPIC_API_KEY || "";
export const hasKey = () => !!KEY();

async function call({ messages, tools, max_tokens }) {
  const body = { model: MODEL, max_tokens: max_tokens || 1100, messages };
  if (tools) body.tools = tools;
  const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "x-api-key": KEY(), "anthropic-version": "2023-06-01" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Anthropic ${res.status}`);
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
}
export async function runNote(note, others) {
  let prompt = `${note.directive}\n\n--- This note's content ---\n${(note.content || "").trim() || "(empty)"}`;
  if (note.useContext) {
    const ctx = (others || []).map((o) => `# ${o.title}\n${o.content || "(no body)"}${o.latest ? `\n[latest result] ${o.latest}` : ""}`).join("\n\n");
    prompt += `\n\n--- My other notes (with their latest results) ---\n${ctx || "(none yet)"}`;
  }
  if (!hasKey()) return `Demo mode — no ANTHROPIC_API_KEY set, so this is a placeholder stamp.\nDirective was: "${(note.directive || "").slice(0, 120)}". Add your key and restart for real results.`;
  const tools = note.useWeb ? [{ type: "web_search_20250305", name: "web_search" }] : undefined;
  return call({ messages: [{ role: "user", content: prompt }], tools, max_tokens: LEN[note.length] || 1100 });
}
export async function askDesk(notes, messages) {
  const ctx = (notes || []).map((n) => {
    const lastOk = (n.runs || []).find((r) => r.status === "done" && r.ok);
    return `## ${n.title || "Untitled"} (${n.agentic ? `agent · ${n.schedule}` : "still note"})\n${(n.content || "").trim().slice(0, 500) || "(no body)"}${lastOk ? `\nLatest result: ${lastOk.body.slice(0, 500)}` : ""}`;
  }).join("\n\n");
  const primer = `You are Quill, answering questions about the user's own notes desk. Here is everything on it:\n\n${ctx || "(empty)"}\n\nAnswer concisely and ground every claim in these notes, naming titles in [brackets]. If the desk doesn't cover it, say so.`;
  if (!hasKey()) return `Demo mode — set ANTHROPIC_API_KEY to ask your desk for real. Your desk holds ${(notes || []).length} note(s).`;
  return call({ messages: [{ role: "user", content: primer }, { role: "assistant", content: "I've read your desk — ask away." }, ...messages.map((m) => ({ role: m.role, content: m.content }))], max_tokens: 1100 });
}
