/* Team tasks: the WhatsApp list of someone's tasks.
 * Run: npm run test:team */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const T = await jiti.import(path.join(root, "src/lib/team-tasks.ts"));

let fails = 0;
const ok = (c, m) => {
  if (c) console.log("ok  ", m);
  else {
    fails++;
    console.log("FAIL", m);
  }
};

const desc = "Emailed a ringly.ie address: Anne\nTheir email: anne@welldoc.ie";
const share = T.shareText("Joey", [{ title: "Call Meares Dental", due_date: "2026-12-08", description: desc }]);
ok(share.startsWith("Hi Joey") && share.includes("1. Call Meares Dental (by 2026-12-08) – anne@welldoc.ie"), "WhatsApp text lists tasks with due dates and emails");
ok(T.shareText("Joey", []).includes("nothing on"), "WhatsApp text when there's nothing on");
ok(T.shareText("Kieran", [{ title: "Ring WellDoc", due_date: null, description: null }]).includes("1. Ring WellDoc\n"),"a task with no date or email is just its title");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
