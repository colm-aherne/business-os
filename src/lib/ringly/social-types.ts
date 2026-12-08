/* What the Socials page gets from /api/outreach/social. No secrets; safe for the browser. */
import type { AutomationRequest, AutomationState } from "./automations-registry";

/**
 * How one post stands on one platform:
 *   scheduled  waiting for its time       posted   went out          drafted  sent to the TikTok inbox to post by hand
 *   waiting    due, not sent yet (TikTok waits for room in its inbox)  due  its time has come, the next check sends it
 *   failed     tried and failed           missed   its time passed with nothing sent
 *   skipped    skipped                    none     not going to this platform
 */
export type SocialPlatformState = "scheduled" | "posted" | "drafted" | "waiting" | "due" | "failed" | "missed" | "skipped" | "none";
export type SocialPlatform = "facebook" | "instagram" | "tiktok" | "google";

export type SocialPost = {
  id: string;
  /** ISO time it's due. */
  at: string;
  /** Written by the autopilot (only these can be skipped here). */
  auto: boolean;
  headline: string;
  eyebrow: string;
  facebookCaption: string;
  instagramCaption: string;
  image: string;
  imageLink: string;
  status: string;
  error: string;
  facebook: SocialPlatformState;
  instagram: SocialPlatformState;
  tiktok: SocialPlatformState;
  /** Google Business Profile (apps-script/google-business): a couple of the day's posts. */
  google: SocialPlatformState;
  canSkip: boolean;
  canRestore: boolean;
  /** Video rows go out as Reels and TikTok videos. */
  kind: "image" | "video";
  /** The live Facebook post, when the poster recorded its id. */
  facebookUrl: string;
};

export type SocialData = {
  posts: SocialPost[];
  /** Every post whose time has come in the last 90 days, newest first: what the Social tab's tracker counts. */
  history: SocialPost[];
  instagramOn: boolean;
  tiktokOn: boolean;
  /** The Google Business poster has posted (or tried to) in the last few days. */
  googleOn: boolean;
  timeZone: string;
  sheetUrl: string;
  links: Record<SocialPlatform, { name: string; handle: string; url: string; manage: string }>;
  checkedAt: string;
  /** The autopilot's switch, as the main account's script last reported it, and its recent requests. */
  autopilot: { account: string; state: AutomationState | null; requests: AutomationRequest[]; error?: string };
};
