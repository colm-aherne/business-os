/* Owner mode (automatic sign-in on this computer only). Run: npm run test:owner */
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") } });
const { isLocalHost, ownerModeOn, ownerEmail } = await jiti.import(path.join(root, "src/lib/auth/owner-mode.ts"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

for (const h of ["localhost:3000", "localhost", "127.0.0.1:3000", "[::1]:3000", "LOCALHOST:3000"]) ok(isLocalHost(h), `${h} is this computer`);
for (const h of [null, "", "192.168.68.112:3000", "evil.com", "localhost.evil.com:3000", "127.0.0.1.nip.io:3000", "[::2]:3000", "0.0.0.0:3000"]) {
  ok(!isLocalHost(h), `${JSON.stringify(h)} is not`);
}

delete process.env.OWNER_MODE;
ok(!ownerModeOn(), "owner mode is off unless asked for");
process.env.OWNER_MODE = "local";
ok(ownerModeOn(), "OWNER_MODE=local turns it on");
process.env.OWNER_MODE = "true";
ok(!ownerModeOn(), "anything else leaves it off");

delete process.env.OWNER_EMAIL;
ok(ownerEmail() === "owner@business-os.local", "the owner identity defaults to a local label");
process.env.OWNER_EMAIL = "Me@Example.com";
ok(ownerEmail() === "me@example.com", "or can be set");
process.env.OWNER_EMAIL = "not an email";
ok(ownerEmail() === "owner@business-os.local", "and falls back if it isn't an address");

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
ok(/-H 127\.0\.0\.1/.test(pkg.scripts.dev) && /-H 127\.0\.0\.1/.test(pkg.scripts.start), "the server only listens on this computer");
const route = fs.readFileSync(path.join(root, "src/app/auth/owner/route.ts"), "utf8");
ok(/isLocalHost\(request\.headers\.get\("host"\)\)/.test(route) && /ownerModeOn\(\)/.test(route), "the sign-in route checks both owner mode and the host");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
