/* The free OpenAI-compatible path (Groq): requests small enough for a free key's tokens-per-minute, and "slow down"
 * answers waited out. No network. Run: npm run test:ai */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, { alias: { "server-only": path.join(root, "node_modules/server-only/empty.js"), "@": path.join(root, "src") } });
const { TOOLS } = await jiti.import(path.join(root, "src/lib/ai/tools.ts"));
const { WRITE_TOOLS } = await jiti.import(path.join(root, "src/lib/ai/write-tools.ts"));
const { toOai } = await jiti.import(path.join(root, "src/lib/ai/orchestrator.ts"));
const { retryAfterMs } = await jiti.import(path.join(root, "src/lib/ai/openai-compatible.ts"));
const { aiConfig } = await jiti.import(path.join(root, "src/lib/ai/config.ts"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

const all = [...TOOLS, ...WRITE_TOOLS];
const chars = JSON.stringify(toOai(all)).length;
const full = all.reduce((n, t) => n + t.description.length, 0);
// 3,150 since Dec 2026: get_manager_data (cold email, social, growth, needs you) added about 120 tokens as one tool.
ok(chars / 3.5 < 3150, `every tool fits in about ${Math.round(chars / 3.5)} tokens (was about 4,700)`);
ok(toOai(all).every((t) => t.function.description.length <= 220 && t.function.description.length > 10), "each tool keeps a short description");
ok(full > JSON.stringify(toOai(all).map((t) => t.function.description)).length, "descriptions are shortened only for this path");

const h = (o) => new Headers(o);
ok(retryAfterMs(h({ "retry-after": "7" })) === 7250, "Retry-After in seconds is honoured");
ok(retryAfterMs(h({ "x-ratelimit-reset-tokens": "7.66s" })) === 7910, "or Groq's token reset time");
ok(retryAfterMs(h({ "x-ratelimit-reset-tokens": "1m2s" })) === 62250, "including minutes");
ok(retryAfterMs(h({})) === 5000, "and 5 seconds when it doesn't say");
ok(aiConfig.small.model === (process.env.AI_SMALL_MODEL || "openai/gpt-oss-120b"), "the default free model is one Groq still offers (gpt-oss-120b)");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
