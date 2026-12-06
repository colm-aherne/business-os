/* Gmail integration settings shared by the server and the Applications page. No secrets here. */

export const GMAIL_PROVIDER = "gmail";

/**
 * Least privilege for what Business OS does with Gmail: read and search mail, and save drafts.
 * gmail.compose is Google's narrowest scope that can create drafts. Business OS never calls Gmail's send endpoints
 * (a test checks the code for them), so every email is sent by you, from Gmail.
 */
export const GMAIL_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
] as const;

/** The permissions in plain words, shown before connecting. */
export const GMAIL_PERMISSIONS = [
  { scope: "gmail.readonly", label: "Read and search your email", why: "So the assistant and contact pages can find and read messages when you ask." },
  { scope: "gmail.compose", label: "Create drafts", why: "So approved replies are saved to your Gmail Drafts. Ringly Manager never sends them; you do." },
  { scope: "email", label: "See your email address", why: "To show which account is connected." },
] as const;

export type GmailStatus = "connected" | "disconnected" | "error" | "expired";

export type GmailConnection = {
  status: GmailStatus;
  email: string | null;
  connectedAt: string | null;
  lastError: string | null;
  scopes: string[];
};
