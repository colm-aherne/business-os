/*
 * Owner mode: Business OS runs on the owner's own computer and signs the owner in automatically, with no login
 * screen and no password. Turned on with OWNER_MODE=local in .env.local.
 *
 * It only works for requests addressed to this computer (localhost, 127.0.0.1 or [::1]), and `npm run dev` only
 * listens on 127.0.0.1, so nobody else on the network can reach it. The database still sees one signed-in owner,
 * so Row Level Security works exactly as before.
 *
 * No secrets here: this file is imported by the proxy as well as the sign-in route.
 */

export function ownerModeOn(): boolean {
  return (process.env.OWNER_MODE ?? "").trim().toLowerCase() === "local";
}

/** The identity the owner is signed in as. Only a label: no email is ever sent to it. */
export function ownerEmail(): string {
  const v = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(v) ? v : "owner@business-os.local";
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * True when the Host header names this computer. Checking the header (not just where the server listens) also stops
 * a web page on another site from reaching it through a hostname that points at 127.0.0.1 (DNS rebinding).
 */
export function isLocalHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = host.trim().toLowerCase();
  const name = h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1) : h.split(":")[0];
  return LOCAL_HOSTS.has(name);
}
