"use client";

import { useRouter } from "next/navigation";
import { FolderPlus, NotebookPen, Pencil } from "lucide-react";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createFolder, createNote, renameFolder, updateDocument } from "@/lib/actions/knowledge";
import type { ActionResult } from "@/lib/actions/shared";
import type { KbDocument } from "@/lib/domain";

type Option = { id: string; label: string };
export type DocOptions = { folders: Option[]; projects: Option[]; contacts: Option[]; categories: string[] };

function MetaFields({
  state,
  doc,
  options,
  withBody,
  defaultFolderId,
}: {
  state: ActionResult<unknown>;
  doc?: KbDocument;
  options: DocOptions;
  withBody: boolean;
  defaultFolderId?: string | null;
}) {
  const e = (f: string) => errorFor(state, f);
  const select = (name: string, list: Option[], value: string | null | undefined, empty: string) =>
    function Select(p: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) {
      return (
        <NativeSelect {...p} name={name} defaultValue={value ?? ""}>
          <option value="">{empty}</option>
          {list.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      );
    };

  return (
    <div className="grid max-h-[62vh] gap-4 overflow-y-auto px-0.5 pb-1">
      <FormField id="doc-title" label="Title" error={e("title")}>
        {(p) => <Input {...p} name="title" defaultValue={doc?.title ?? ""} autoFocus autoComplete="off" />}
      </FormField>
      {withBody && (
        <FormField id="doc-body" label="Note" error={e("body")}>
          {(p) => <Textarea {...p} name="body" rows={10} defaultValue={doc?.body ?? ""} className="font-mono text-sm" />}
        </FormField>
      )}
      <FormField id="doc-description" label="Description" error={e("description")}>
        {(p) => <Textarea {...p} name="description" rows={2} defaultValue={doc?.description ?? ""} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="doc-category" label="Category" hint="e.g. Policy, SOP, Brand" error={e("category")}>
          {(p) => (
            <>
              <Input {...p} name="category" defaultValue={doc?.category ?? ""} list="doc-categories" autoComplete="off" />
              <datalist id="doc-categories">
                {options.categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
        </FormField>
        <FormField id="doc-tags" label="Tags" hint="Separate with commas" error={e("tags")}>
          {(p) => <Input {...p} name="tags" defaultValue={doc?.tags.join(", ") ?? ""} />}
        </FormField>
      </div>
      <FormField id="doc-folder" label="Folder" error={e("folder_id")}>
        {select("folder_id", options.folders, doc ? doc.folder_id : defaultFolderId, "No folder")}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="doc-project" label="Project" error={e("project_id")}>
          {select("project_id", options.projects, doc?.project_id, "No project")}
        </FormField>
        <FormField id="doc-contact" label="Contact" error={e("contact_id")}>
          {select("contact_id", options.contacts, doc?.contact_id, "No contact")}
        </FormField>
      </div>
    </div>
  );
}

export function NewNoteButton({ options, folderId }: { options: DocOptions; folderId?: string | null }) {
  const router = useRouter();
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <NotebookPen aria-hidden />
          New note
        </Button>
      }
      title="New note"
      description="Write a procedure, policy or anything the business should remember."
      className="sm:max-w-2xl"
      action={async (prev, fd) => {
        const r = await createNote(prev, fd);
        if (r.ok && r.data) router.push(`/knowledge/${r.data.id}`);
        return r;
      }}
      submitLabel="Save note"
    >
      {(state) => <MetaFields state={state} options={options} withBody defaultFolderId={folderId} />}
    </FormDialog>
  );
}

export function EditDocumentButton({ doc, options }: { doc: KbDocument; options: DocOptions }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Pencil aria-hidden />
          Edit
        </Button>
      }
      title={doc.source === "note" ? "Edit note" : "Edit document details"}
      className={doc.source === "note" ? "sm:max-w-2xl" : undefined}
      action={updateDocument.bind(null, doc.id)}
    >
      {(state) => <MetaFields state={state} doc={doc} options={options} withBody={doc.source === "note"} />}
    </FormDialog>
  );
}

export function NewFolderButton() {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground">
          <FolderPlus aria-hidden />
          New folder
        </Button>
      }
      title="New folder"
      action={createFolder}
      submitLabel="Create folder"
    >
      {(state) => (
        <FormField id="folder-name" label="Name" error={errorFor(state, "name")}>
          {(p) => <Input {...p} name="name" autoFocus autoComplete="off" />}
        </FormField>
      )}
    </FormDialog>
  );
}

export function RenameFolderButton({ id, name }: { id: string; name: string }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <Pencil aria-hidden />
          Rename folder
        </Button>
      }
      title="Rename folder"
      action={renameFolder.bind(null, id)}
    >
      {(state) => (
        <FormField id="folder-rename" label="Name" error={errorFor(state, "name")}>
          {(p) => <Input {...p} name="name" defaultValue={name} autoFocus autoComplete="off" />}
        </FormField>
      )}
    </FormDialog>
  );
}
