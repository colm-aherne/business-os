// Types for ported.js (plain JavaScript kept identical to the Apps Script logic).
/* eslint-disable @typescript-eslint/no-explicit-any */

export const DAILY_CAP: number;
export const CAP_START: number;
export const CAP_STEP: number;
export const MED_SPA_ONLY: boolean;
export const CAP_MIN: number;
export const FOLLOWUP_CAP: number;
export const FOLLOWUP_AFTER: number;
export const FOLLOWUP_WITHIN: number;
export const BOUNCE_LIMIT: number;
export const BOUNCE_HOLD: number;
export const NO_HOLD: number;
export const START_MIN: number;
export const END_MIN: number;
export const TICK_MIN: number;
export const FIXED_CAP: Record<string, number>;
export const MARKER: RegExp;
export const PLACEHOLDER: RegExp;
export const BLOCKED: RegExp;
export const DIGEST_MIN: number;
export const TRADE_SHEET_ID: string;
export const TRADE_PER_DAY: number;
export const AUTO_REPLY_DELAY: number;
export const AUTO_REPLY_CAP: number;
export const MANUAL_STATUSES: string[];

export function addr_(s: unknown): string;
export function displayName_(s: unknown): string;
export function stripQuoted_(t: unknown): string;
export function cleanSnippet_(s: unknown): string;
export function splitAddresses_(s: unknown): string[];

export const STATUS_FOR_REPLY: Record<"bounce" | "auto" | "no" | "yes" | "maybe", string>;
export const AUTO_SUBJECT: RegExp;
export const AUTO_TEXT: RegExp;
export const NO_TEXT: RegExp;
export const YES_TEXT: RegExp;
export const NOT_YES: RegExp;
export function classifyReply_(text: unknown, subject: unknown, autoHeader: unknown): "auto" | "no" | "yes" | "maybe";
export const SUBJ_PATTERNS: [RegExp, string][];
export function fromSubject_(subject: unknown, email: unknown): { business: string; script: string };
export function guessNiche_(text: unknown): string;

export const CLINIC_: string[];
export const TRADE_: (one: string) => string[];
export const NICHE: Record<string, string[]>;

export const SETTINGS_TAB: string;
export const SETTINGS_MAX_PER_DAY: number;
export const WEEKDAYS: string[];
export const SETTING_FIELDS: [string, string, number, number, string][];
export const ACCOUNT_FIELDS: [string, string, number, number, string][];

export type AccountSettings = { mode: "auto" | "fixed" | "off"; perDay: number; followUps: number };
export type Settings = {
  accounts: Record<string, AccountSettings>;
  days: number[];
  start: number;
  end: number;
  gapMin: number;
  gapMax: number;
  followUpAfter: number;
  followUpWithin: number;
  capStart: number;
  capStep: number;
  capMin: number;
  capMax: number;
  bounceCut: number;
  bounceHold: number;
  noHold: number;
  tradePerDay: number;
  finderOn: boolean;
  finderPerDay: number;
  finderIreland: boolean;
  finderUK: boolean;
  autoReplyOn: boolean;
  autoReplyDelay: number;
  autoReplyPerDay: number;
  digestOn: boolean;
  digestAt: number;
};

export function settingsDefaults_(): Settings;
export function applyRows_(s: Settings, rows: Record<string, string>): void;
export function parseSetting_(f: [string, string, number, number, string], raw: unknown): any;
export function showSetting_(f: [string, string, number, number, string], v: any): string;
export function clamp_(n: number, lo: number, hi: number): number;
export function dedupeDays_(d: number[]): number[];
export function hhmm_(mins: number): string;
export function daysText_(days: number[]): string;
export function cleanSettings_(input: unknown, cur: Settings): Settings;
export function settingsRows_(s: Settings): string[][];
