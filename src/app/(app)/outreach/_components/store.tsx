"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Settings } from "@/lib/ringly/ported";
import {
  capOf,
  sentOf,
  short,
  type AccountState,
  type Convo,
  type ConvoMsg,
  type Lead,
  type OutreachRow,
  type QueueItem,
  type SettingsState,
  type StatusInfo,
  type TeamState,
  type Template,
  type View,
} from "@/lib/ringly/view";

/*
 * Client state for the Outreach module, ported from the page script in ringly-outreach/public/dashboard.html.
 * `all` holds every account; the derived `data` is narrowed to the account picked in the header.
 */

type Sync = { state: "spin" | "ok" | "warn" | "bad"; text: string };

type Data = {
  outreach: OutreachRow[];
  leads: Lead[];
  templates: Template[];
  templatesRev: string;
  tplAccount: string;
  sentToday: number;
  dailyCap: number;
  team: boolean;
  followUpCap: number;
  sheetUrl: string;
  lastLeadRun: { at: string; count: number; note?: string } | null;
};

type All = {
  team: TeamState;
  outreach: OutreachRow[];
  leads: Lead[];
  tpl: Record<string, { templates: Template[]; rev: string }>;
  sheetUrl: Record<string, string>;
  leadRuns: Record<string, { at: string; count: number; note?: string }>;
  failed: string[];
};

export type Store = {
  /** The outreach API, for tabs that load their own data (Automations). */
  api: <T>(path: string, body?: unknown) => Promise<T>;
  apiBase: string;
  status: StatusInfo | null;
  all: All | null;
  data: Data | null;
  view: View;
  account: string;
  setAccount: (a: string) => void;
  sync: Sync;
  banner: string;
  loading: boolean;
  queue: QueueItem[] | null;
  load: () => Promise<void>;
  loadStatus: () => Promise<void>;
  loadQueue: (quiet?: boolean) => Promise<void>;
  chatId: string | null;
  openChat: (id: string) => void;
  closeChat: () => void;
  loadConvo: (id: string) => Promise<void>;
  saveRow: (id: string, patch: Partial<OutreachRow>) => Promise<void>;
  skipDraft: (id: string) => Promise<boolean>;
  saveScript: (account: string, tpl: Template, rev: string) => Promise<boolean>;
  saveSettings: (v: Settings, rev: string) => Promise<SettingsState | null>;
  disconnect: (email: string) => Promise<void>;
  checkAccount: (email: string) => Promise<void>;
};

const StoreContext = createContext<Store | null>(null);

export function useOutreach(): Store {
  const s = use(StoreContext);
  if (!s) throw new Error("useOutreach must be used inside <OutreachProvider>");
  return s;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? "Something went wrong"));

export function OutreachProvider({ apiBase, children }: { apiBase: string; children: React.ReactNode }) {
  const router = useRouter();
  const api = useCallback(
    async <T,>(path: string, body?: unknown): Promise<T> => {
      const r = await fetch(`${apiBase}/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
      if (r.status === 401) {
        router.push("/login?next=/outreach");
        throw new Error("Sign in first.");
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Something went wrong.");
      return d as T;
    },
    [apiBase, router],
  );

  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [all, setAll] = useState<All | null>(null);
  const [queueAll, setQueueAll] = useState<QueueItem[] | null>(null);
  const [convo, setConvo] = useState<Record<string, Convo>>({});
  const convoRef = useRef(convo);
  convoRef.current = convo;
  const [account, setAccountState] = useState("all");
  const [sync, setSync] = useState<Sync>({ state: "spin", text: "Loading…" });
  const [banner, setBanner] = useState("");
  const [loading, setLoading] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const a = localStorage.getItem("bos.outreach.account");
      if (a) setAccountState(a);
    } catch {}
  }, []);
  const setAccount = useCallback((a: string) => {
    setAccountState(a);
    try {
      localStorage.setItem("bos.outreach.account", a);
    } catch {}
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api<StatusInfo>("status"));
    } catch (e) {
      setBanner(errMsg(e));
    }
  }, [api]);

  const loadQueue = useCallback(
    async (quiet = false) => {
      const connected = (status?.accounts ?? []).filter((a) => a.connected).map((a) => a.email);
      if (!connected.length) {
        setQueueAll([]);
        return;
      }
      if (!quiet) setQueueAll(null);
      const failed: string[] = [];
      const lists = await Promise.all(
        connected.map((e) =>
          api<QueueItem[]>(`queue?email=${encodeURIComponent(e)}`).catch((err) => {
            failed.push(`${short(e)}: ${errMsg(err)}`);
            return [] as QueueItem[];
          }),
        ),
      );
      setQueueAll(lists.flat().sort((a, b) => String(a.date).localeCompare(String(b.date))));
      if (failed.length) toast.error(`Some drafts couldn't load. ${failed.join(" ")}`);
    },
    [api, status],
  );

  /* Reads each warm thread (Needs reply, Interested, Call booked; 6 at a time) to see who wrote last. */
  const checkThreads = useCallback(
    async (rows: OutreachRow[]) => {
      const ids = rows
        .filter((o) => ["Replied", "Interested", "Call booked"].includes(o.status) && !convoRef.current[o.threadId]?.m)
        .map((o) => o.threadId);
      if (!ids.length) return;
      setSync({ state: "spin", text: `Checking ${ids.length} ${ids.length === 1 ? "conversation" : "conversations"}…` });
      let i = 0;
      const found: Record<string, Convo> = {};
      const next = async () => {
        while (i < ids.length) {
          const id = ids[i++];
          try {
            found[id] = { m: await api<ConvoMsg[]>(`conversation?id=${encodeURIComponent(id)}`) };
          } catch {
            // leave unloaded: the row falls back to the sheet's status
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, ids.length) }, next));
      setConvo((c) => ({ ...c, ...found }));
    },
    [api],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setSync({ state: "spin", text: "Syncing Gmail…" });
    setConvo({});
    try {
      const st = await api<StatusInfo>("status");
      setStatus(st);
      const connected = st.accounts.filter((a) => a.connected).map((a) => a.email);
      if (!connected.length) {
        setAll(null);
        setSync({ state: "warn", text: "No accounts connected" });
        setBanner("");
        return;
      }
      const team = await api<TeamState>("team");
      // One request per account, so a slow or broken account can't hold up the others.
      const res = await Promise.all(
        connected.map((e) =>
          api<AccountState>(`account?email=${encodeURIComponent(e)}`).catch((err) => ({ email: e, failed: errMsg(err) })),
        ),
      );
      const next: All = { team, outreach: [], leads: [], tpl: {}, sheetUrl: {}, leadRuns: {}, failed: [] };
      let complete = true;
      for (const a of res) {
        if ("failed" in a) {
          next.failed.push(`${short(a.email)}: ${a.failed}`);
          complete = false;
          continue;
        }
        next.outreach.push(...a.outreach);
        next.leads.push(...a.leads);
        next.sheetUrl[a.email] = a.sheetUrl;
        if (a.templates.length) next.tpl[a.email] = { templates: a.templates, rev: a.templatesRev };
        try {
          if (a.lastLeadRun) next.leadRuns[a.email] = JSON.parse(a.lastLeadRun);
        } catch {}
        if (!a.syncComplete) complete = false;
      }
      const notConnected = st.accounts.filter((a) => !a.connected).length;
      setAll(next);
      setBanner(next.failed.length ? `Some data couldn't load. ${next.failed.join(" ")}` : "");
      await checkThreads(next.outreach);
      setSync(
        complete
          ? { state: notConnected ? "warn" : "ok", text: `Synced ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}${notConnected ? ` · ${notConnected} not connected` : ""}` }
          : { state: "warn", text: "Partly synced. Refresh again" },
      );
    } catch (e) {
      setSync({ state: "bad", text: "Couldn't load" });
      setBanner(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [api, checkThreads]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (status && queueAll === null) void loadQueue(true);
  }, [status, queueAll, loadQueue]);

  const view = useMemo<View>(
    () => ({ me: all?.team.me ?? "", senders: all?.team.senders ?? status?.accounts.map((a) => a.email) ?? [], convo }),
    [all, status, convo],
  );

  const data = useMemo<Data | null>(() => {
    if (!all) return null;
    const T = all.team;
    const one = account !== "all" && T.senders.includes(account);
    const list = one ? [account] : T.senders;
    const sum = (f: (e: string) => number) => list.reduce((n, x) => n + f(x), 0);
    // Scripts are saved per account, so "All accounts" shows the main account's.
    const main = T.senders[3];
    const tplAccount = one ? account : all.tpl[main] ? main : (Object.keys(all.tpl)[0] ?? main);
    const tpl = all.tpl[tplAccount] ?? { templates: [], rev: "0" };
    const runs = list
      .map((x) => all.leadRuns[x])
      .filter(Boolean)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return {
      outreach: one ? all.outreach.filter((o) => o.account === account) : all.outreach,
      leads: one ? all.leads.filter((l) => l.account === account) : all.leads,
      templates: tpl.templates,
      templatesRev: tpl.rev,
      tplAccount,
      sentToday: sum((e) => sentOf(T, e)),
      dailyCap: sum((e) => capOf(T, e)),
      team: !one,
      followUpCap: sum((x) => {
        const a = T.settings.values.accounts[x];
        return !a || a.mode === "off" ? 0 : Number(a.followUps) || 0;
      }),
      sheetUrl: one ? (all.sheetUrl[account] ?? "#") : T.masterUrl,
      lastLeadRun: runs[0] ?? null,
    };
  }, [all, account]);

  const queue = useMemo(
    () => (queueAll === null ? null : account === "all" ? queueAll : queueAll.filter((q) => q.account === account)),
    [queueAll, account],
  );

  const loadConvo = useCallback(
    async (id: string) => {
      setConvo((c) => ({ ...c, [id]: { loading: true } }));
      try {
        const m = await api<ConvoMsg[]>(`conversation?id=${encodeURIComponent(id)}`);
        setConvo((c) => ({ ...c, [id]: { m } }));
      } catch (e) {
        setConvo((c) => ({ ...c, [id]: { err: errMsg(e) } }));
      }
    },
    [api],
  );

  const openChat = useCallback(
    (id: string) => {
      setChatId(id);
      if (!convoRef.current[id]?.m) void loadConvo(id);
    },
    [loadConvo],
  );

  const patchRow = (id: string, patch: Partial<OutreachRow>) =>
    setAll((a) => (a ? { ...a, outreach: a.outreach.map((o) => (o.threadId === id ? { ...o, ...patch } : o)) } : a));

  const saveRow = useCallback(
    async (id: string, patch: Partial<OutreachRow>) => {
      const before = all?.outreach.find((o) => o.threadId === id);
      patchRow(id, patch);
      try {
        await api("outreach", { id, patch });
        toast.success("Saved");
      } catch (e) {
        if (before) patchRow(id, before);
        toast.error(errMsg(e));
      }
    },
    [api, all],
  );

  const skipDraft = useCallback(
    async (id: string) => {
      try {
        await api("skip-draft", { id });
        setQueueAll((q) => (q ? q.filter((x) => x.id !== id) : q));
        return true;
      } catch (e) {
        toast.error(errMsg(e));
        return false;
      }
    },
    [api],
  );

  const saveScript = useCallback(
    async (acc: string, tpl: Template, rev: string) => {
      try {
        const r = await api<{ rev: string }>("script", { email: acc, tpl, rev });
        setAll((a) => {
          if (!a) return a;
          const cur = a.tpl[acc] ?? { templates: [], rev: "0" };
          return {
            ...a,
            tpl: { ...a.tpl, [acc]: { rev: r.rev, templates: cur.templates.map((t) => (t.id === tpl.id ? tpl : t)) } },
          };
        });
        toast.success(`Script saved for ${short(acc)}`);
        return true;
      } catch (e) {
        toast.error(errMsg(e));
        return false;
      }
    },
    [api],
  );

  const saveSettings = useCallback(
    async (v: Settings, rev: string) => {
      try {
        const st = await api<SettingsState>("settings", { input: v, rev });
        setAll((a) => (a ? { ...a, team: { ...a.team, settings: st } } : a));
        toast.success("Settings saved for every account");
        return st;
      } catch (e) {
        toast.error(errMsg(e));
        return null;
      }
    },
    [api],
  );

  const disconnect = useCallback(
    async (email: string) => {
      try {
        await api("disconnect", { email });
        toast.success(`${email} disconnected`);
        await load();
      } catch (e) {
        toast.error(errMsg(e));
      }
    },
    [api, load],
  );

  const checkAccount = useCallback(
    async (email: string) => {
      try {
        const r = await api<{ ok: boolean; email?: string; messages?: number; error?: string }>("check", { email });
        if (r.ok) toast.success(`${email} works: ${r.messages?.toLocaleString("en-GB") ?? 0} messages in Gmail.`);
        else toast.error(r.error ?? "That account isn't working.");
      } catch (e) {
        toast.error(errMsg(e));
      }
    },
    [api],
  );

  const value: Store = {
    api,
    apiBase,
    status,
    all,
    data,
    view,
    account,
    setAccount,
    sync,
    banner,
    loading,
    queue,
    load,
    loadStatus,
    loadQueue,
    chatId,
    openChat,
    closeChat: () => setChatId(null),
    loadConvo,
    saveRow,
    skipDraft,
    saveScript,
    saveSettings,
    disconnect,
    checkAccount,
  };

  return <StoreContext value={value}>{children}</StoreContext>;
}
