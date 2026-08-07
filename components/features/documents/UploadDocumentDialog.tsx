"use client";
/**
 * Upload a document (T034, FR-012).
 *
 * Two steps, one dialog: the file goes straight from the browser to the
 * private bucket (compressed first if it is a photo), and only then does the
 * server action record it. Doing it in that order means a 10 MB PDF never
 * travels through a server action, and a failed metadata save can tidy the
 * orphaned object up behind itself.
 *
 * The recording step also queues the AI read of a PDF (T045) — nothing to see
 * here, because extraction is asynchronous: the review screen picks the job up
 * from the document.
 */
import * as React from "react";
import { Upload } from "lucide-react";

import { createDocumentWithExtraction } from "@/lib/db/extraction";
import { Constants } from "@/lib/db";
import { removePropertyFile, uploadPropertyFile } from "@/lib/utils/upload";
import {
  DOC_CATEGORY_LABELS,
  DOCUMENT_FILE_ACCEPT,
  documentFileProblem,
  formatBytes,
  IMAGE_MAX_DIMENSION,
  MAX_DOCUMENT_BYTES,
} from "@/lib/validators/document";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

/** "birchwood-lease-2026.pdf" → "Birchwood lease 2026". */
function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  if (base === "") return "";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function UploadDocumentDialog({
  propertyId,
  defaultCategory = "other",
  trigger,
}: {
  propertyId: string;
  defaultCategory?: string;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const [open, setOpen] = React.useState(false);
  const [formKey, setFormKey] = React.useState(0);
  const [title, setTitle] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  function reset() {
    setTitle("");
    setError(null);
    setFormKey((key) => key + 1);
  }

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setError(file ? documentFileProblem(file) : null);
    if (file && title.trim() === "") {
      setTitle(titleFromFileName(file.name));
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      setError(null);
      const file = formData.get("file");
      if (!(file instanceof File) || file.size === 0) {
        setError("Choose a file to upload.");
        return;
      }

      const uploaded = await uploadPropertyFile({ propertyId, file });
      if (!uploaded.ok) {
        setError(uploaded.error);
        return;
      }

      // The file itself must not travel to the server action — the object is
      // already in the bucket; only its path matters from here.
      formData.delete("file");
      formData.set("storage_path", uploaded.path);
      formData.set("mime_type", uploaded.mimeType);
      formData.set("size_bytes", String(uploaded.size));

      // Records the document and, for a PDF, queues the matching AI
      // extraction. A queue failure never fails the upload (Constitution P3).
      const result = await createDocumentWithExtraction(formData);
      if (result.ok) {
        setOpen(false);
        reset();
      } else {
        await removePropertyFile(uploaded.path);
        setError(result.error ?? "Could not save that document. Try again.");
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Upload data-icon="inline-start" />
              Upload
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload a document</DialogTitle>
          <DialogDescription>
            PDFs up to {formatBytes(MAX_DOCUMENT_BYTES)}. Photos are resized to{" "}
            {IMAGE_MAX_DIMENSION}px and converted to WebP before they leave your
            device.
          </DialogDescription>
        </DialogHeader>

        <form key={formKey} onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />

          <div className="grid gap-2">
            <Label htmlFor="document-file">File</Label>
            <input
              id="document-file"
              name="file"
              type="file"
              accept={DOCUMENT_FILE_ACCEPT}
              required
              onChange={onFileChange}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs file:font-medium focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="document-title">Title</Label>
            <Input
              id="document-title"
              name="title"
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
              placeholder="Birchwood lease 2026"
              maxLength={200}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="document-category">Category</Label>
            <select
              id="document-category"
              name="category"
              defaultValue={defaultCategory}
              className={selectClass}
            >
              {Constants.public.Enums.doc_category.map((value) => (
                <option key={value} value={value}>
                  {DOC_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          <Label className="flex items-start gap-2.5 rounded-lg border border-border p-2.5 font-normal has-checked:border-cedar has-checked:bg-cedar/5">
            <input
              type="checkbox"
              name="shared_with_tenants"
              className="mt-0.5 accent-cedar"
            />
            <span className="grid gap-0.5">
              <span className="text-sm font-medium">Share with members</span>
              <span className="text-xs text-muted-foreground">
                Tenants and family see this in their portal. Leave it off and it
                stays owner-and-manager only.
              </span>
            </span>
          </Label>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Uploading…" : "Upload document"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
