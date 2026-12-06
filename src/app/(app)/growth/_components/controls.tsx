"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { savePost, saveSnapshot, setPostContentType, syncSocialNow } from "@/lib/actions/growth";
import { CONTENT_TYPES, PLATFORMS, PLATFORM_LABEL, type Platform } from "@/lib/growth";

/** The content-type picker on each post. Saving a label keeps it through every later sync. */
export function ContentTypeSelect({ id, value, known }: { id: string; value: string | null; known: string[] }) {
  const [v, setV] = useState(value ?? "");
  const [pending, start] = useTransition();
  const options = [...new Set([...CONTENT_TYPES, ...known, ...(value ? [value] : [])])];
  return (
    <div className="flex items-center gap-1.5">
      <NativeSelect
        aria-label="Content type"
        value={v}
        disabled={pending}
        className="min-w-36"
        onChange={(e) => {
          let next = e.target.value;
          if (next === "__new") {
            next = (window.prompt("Name the new content type (e.g. “founder story”)") ?? "").trim().toLowerCase();
            if (!next) return;
          }
          const prev = v;
          setV(next);
          start(async () => {
            const r = await setPostContentType(id, next);
            if (!r.ok) {
              setV(prev);
              toast.error(r.message ?? "Couldn't label the post.");
            }
          });
        }}
      >
        <option value="">Unlabelled</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value="__new">New type…</option>
      </NativeSelect>
      {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />}
    </div>
  );
}

export function SnapshotButton({ platform, today, label = "Enter numbers" }: { platform?: Platform; today: string; label?: string }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <Plus aria-hidden />
          {label}
        </Button>
      }
      title="Enter today's numbers"
      description="Copy them from the app (Meta Business Suite → Insights, TikTok Studio → Analytics). Leave out what you don't have. Do it weekly and the follower trend fills in."
      action={saveSnapshot}
      submitLabel="Save numbers"
    >
      {(state) => {
        const e = (f: string) => errorFor(state, f);
        return (
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="platform" label="Platform" error={e("platform")}>
                {(p) => (
                  <NativeSelect {...p} name="platform" defaultValue={platform ?? "facebook"}>
                    {PLATFORMS.map((x) => (
                      <option key={x} value={x}>
                        {PLATFORM_LABEL[x]}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </FormField>
              <FormField id="day" label="Date" error={e("day")}>
                {(p) => <Input {...p} name="day" type="date" defaultValue={today} />}
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="followers" label="Followers" error={e("followers")}>
                {(p) => <Input {...p} name="followers" inputMode="numeric" autoFocus />}
              </FormField>
              <FormField id="reach" label="Reach (that day or week)" error={e("reach")}>
                {(p) => <Input {...p} name="reach" inputMode="numeric" />}
              </FormField>
              <FormField id="views" label="Views" error={e("views")}>
                {(p) => <Input {...p} name="views" inputMode="numeric" />}
              </FormField>
              <FormField id="profile_visits" label="Profile visits" error={e("profile_visits")}>
                {(p) => <Input {...p} name="profile_visits" inputMode="numeric" />}
              </FormField>
            </div>
          </div>
        );
      }}
    </FormDialog>
  );
}

export function AddPostButton({ today }: { today: string }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <Plus aria-hidden />
          Add a post
        </Button>
      }
      title="Add a post by hand"
      description="For posts with no automatic feed (TikTok, Facebook). Paste its link and the numbers from the app; adding the same link again updates it."
      action={savePost}
      submitLabel="Save post"
    >
      {(state) => {
        const e = (f: string) => errorFor(state, f);
        return (
          <div className="grid max-h-[60vh] gap-4 overflow-y-auto px-0.5 pb-1">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="platform" label="Platform" error={e("platform")}>
                {(p) => (
                  <NativeSelect {...p} name="platform" defaultValue="tiktok">
                    {PLATFORMS.map((x) => (
                      <option key={x} value={x}>
                        {PLATFORM_LABEL[x]}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </FormField>
              <FormField id="posted_on" label="Posted on" error={e("posted_on")}>
                {(p) => <Input {...p} name="posted_on" type="date" defaultValue={today} />}
              </FormField>
            </div>
            <FormField id="url" label="Link to the post" error={e("url")}>
              {(p) => <Input {...p} name="url" type="url" placeholder="https://www.tiktok.com/@ringly_ireland/video/…" autoFocus />}
            </FormField>
            <FormField id="content_type" label="Content type" error={e("content_type")}>
              {(p) => (
                <NativeSelect {...p} name="content_type" defaultValue="">
                  <option value="" disabled>
                    Pick one
                  </option>
                  {CONTENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {(["views", "reach", "likes", "comments", "shares", "saves"] as const).map((k) => (
                <FormField key={k} id={k} label={k[0].toUpperCase() + k.slice(1)} error={e(k)}>
                  {(p) => <Input {...p} name={k} inputMode="numeric" />}
                </FormField>
              ))}
            </div>
            <FormField id="caption" label="Caption (optional)" error={e("caption")}>
              {(p) => <Textarea {...p} name="caption" rows={2} />}
            </FormField>
          </div>
        );
      }}
    </FormDialog>
  );
}

export function SyncButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await syncSocialNow();
          if (r.ok) toast.success(r.message ?? "Synced");
          else toast.error(r.message ?? "The sync failed.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
      Sync now
    </Button>
  );
}
