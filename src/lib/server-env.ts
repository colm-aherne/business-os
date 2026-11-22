import "server-only";

// Server-only settings. Importing this file from a Client Component fails the build,
// which keeps these values out of browser bundles (PRD 8).

/** Sign-up is open until the owner account exists; set ALLOW_SIGNUP=false afterwards. */
export function isSignupAllowed(): boolean {
  return (process.env.ALLOW_SIGNUP ?? "true").toLowerCase() !== "false";
}
