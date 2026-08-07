"use client";
/**
 * Report a maintenance issue (T053, FR-014).
 *
 * One form, two front doors: a tenant opens it from the portal with their unit
 * already decided, an owner opens it from the dashboard and chooses where. The
 * only difference is what `fixedUnit` is set to, which is how it should be —
 * the same fault, reported the same way, whoever noticed it.
 *
 * Photos go straight from the browser to the private bucket, compressed to
 * ≤1600px WebP on the way (lib/utils/upload.ts): a six-megabyte phone photo
 * lands at a few hundred kilobytes, and a 4G upload from a hallway finishes.
 * Only the storage keys travel to the server action. If the request itself
 * then fails, the objects just uploaded are removed again, so a retry never
 * leaves litter in the bucket.
 *
 * The submit is driven through a transition rather than `useActionState` — the
 * upload has to happen between the click and the action, and the success state
 * has to be set without a state-setting effect (React Compiler rightly rejects
 * those).
 */
import * as React from "react";
import Link from "next/link";
import { Camera, CircleCheck, Send, X } from "lucide-react";

import { createMaintenanceRequest } from "@/lib/db/maintenance";
import { Constants, type Tables } from "@/lib/db";
import {
  removePropertyFile,
  uploadPropertyFile,
} from "@/lib/utils/upload";
import {
  MAINTENANCE_PHOTO_ACCEPT,
  MAINTENANCE_PHOTO_FOLDER,
  MAINTENANCE_PHOTO_LIMIT,
  maintenancePhotoProblem,
  PRIORITY_LABELS,
  REQUEST_CATEGORY_LABELS,
} from "@/lib/validators/maintenance";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const fieldClass =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

interface Preview {
  id: string;
  file: File;
  /** Object URL — revoked when the photo is removed or the form resets. */
  url: string;
}

export function MaintenanceRequestForm({
  propertyId,
  mode,
  units,
  rooms,
  fixedUnit = null,
  listHref,
}: {
  propertyId: string;
  mode: Tables<"properties">["mode"];
  units: Pick<Tables<"units">, "id" | "name">[];
  rooms: Pick<Tables<"rooms">, "id" | "name">[];
  /** A tenant reports against their own unit; the picker is replaced by this. */
  fixedUnit?: Pick<Tables<"units">, "id" | "name"> | null;
  /** Where "Back to requests" goes after a successful submission. */
  listHref: string;
}) {
  const [photos, setPhotos] = React.useState<Preview[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [submittedId, setSubmittedId] = React.useState<string | null>(null);
  const [formKey, setFormKey] = React.useState(0);
  const [pending, startTransition] = React.useTransition();

  const rental = mode === "rental";
  const showUnitPicker = !fixedUnit && rental && units.length > 0;
  const showRoomPicker = !fixedUnit && !rental && rooms.length > 0;

  function addPhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (chosen.length === 0) return;

    const room = MAINTENANCE_PHOTO_LIMIT - photos.length;
    if (room <= 0) {
      setError(`That is already ${MAINTENANCE_PHOTO_LIMIT} photos.`);
      return;
    }

    const accepted: Preview[] = [];
    for (const file of chosen.slice(0, room)) {
      const problem = maintenancePhotoProblem(file);
      if (problem) {
        setError(problem);
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file,
        url: URL.createObjectURL(file),
      });
    }
    if (accepted.length > 0) {
      setError(chosen.length > room ? `Only ${MAINTENANCE_PHOTO_LIMIT} photos fit.` : null);
      setPhotos((current) => [...current, ...accepted]);
    }
  }

  function removePhoto(id: string) {
    setPhotos((current) => {
      const target = current.find((photo) => photo.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return current.filter((photo) => photo.id !== id);
    });
  }

  function reportAnother() {
    setSubmittedId(null);
    setError(null);
    setFormKey((key) => key + 1);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    // Capture synchronously: `currentTarget` is gone by the time the
    // transition resumes.
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    formData.delete("photo_files");
    const attached = photos;

    startTransition(async () => {
      setError(null);

      const uploaded: string[] = [];
      for (const photo of attached) {
        const result = await uploadPropertyFile({
          propertyId,
          file: photo.file,
          folder: MAINTENANCE_PHOTO_FOLDER,
        });
        if (!result.ok) {
          await Promise.all(uploaded.map(removePropertyFile));
          setError(result.error);
          return;
        }
        uploaded.push(result.path);
      }
      for (const path of uploaded) formData.append("photos", path);

      const result = await createMaintenanceRequest(formData);
      if (result.ok && result.requestId) {
        for (const photo of attached) URL.revokeObjectURL(photo.url);
        setPhotos([]);
        setSubmittedId(result.requestId);
        return;
      }

      // Nothing was recorded, so nothing should be left in the bucket.
      await Promise.all(uploaded.map(removePropertyFile));
      setError(result.error ?? "That request could not be submitted. Try again.");
    });
  }

  if (submittedId) {
    return (
      <Card className="items-center py-10 text-center">
        <CardHeader className="items-center">
          <CircleCheck className="mx-auto size-8 text-cedar" />
          <CardTitle>Reported</CardTitle>
          <CardDescription className="max-w-sm">
            It is on the list and the people who look after this property can
            see it. HomeOS is reading it now for a first assessment — that
            appears on the request in a moment.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap justify-center gap-2">
          <Button render={<Link href={listHref} />}>Back to requests</Button>
          <Button variant="outline" onClick={reportAnother}>
            Report something else
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>What is wrong?</CardTitle>
        <CardDescription>
          Describe it the way you would to a neighbour. A photo does more than a
          paragraph.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form key={formKey} onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {fixedUnit ? (
            <input type="hidden" name="unit_id" value={fixedUnit.id} />
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="request-title">Title</Label>
            <Input
              id="request-title"
              name="title"
              placeholder="Kitchen tap dripping"
              maxLength={160}
              required
              autoFocus
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="request-description">What is happening</Label>
            <textarea
              id="request-description"
              name="description"
              rows={5}
              maxLength={4000}
              required
              placeholder="Since Tuesday the cold tap drips even when it is fully closed. There is a damp patch in the cupboard underneath."
              className={fieldClass}
            />
            <p className="text-xs text-muted-foreground">
              When it started, whether it is getting worse, and anything you
              have already tried.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {fixedUnit ? (
              <div className="grid gap-2">
                <Label>Location</Label>
                <p className="flex h-8 items-center rounded-lg border border-dashed border-border px-2.5 text-sm text-muted-foreground">
                  {fixedUnit.name}
                </p>
              </div>
            ) : showUnitPicker ? (
              <div className="grid gap-2">
                <Label htmlFor="request-unit">Unit</Label>
                <select
                  id="request-unit"
                  name="unit_id"
                  defaultValue=""
                  className={selectClass}
                >
                  <option value="">Common areas / whole property</option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : showRoomPicker ? (
              <div className="grid gap-2">
                <Label htmlFor="request-room">Room</Label>
                <select
                  id="request-room"
                  name="room_id"
                  defaultValue=""
                  className={selectClass}
                >
                  <option value="">Not room-specific</option>
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="grid gap-2">
              <Label htmlFor="request-category">Kind of problem</Label>
              <select
                id="request-category"
                name="category"
                defaultValue="other"
                className={selectClass}
              >
                {Constants.public.Enums.request_category.map((value) => (
                  <option key={value} value={value}>
                    {REQUEST_CATEGORY_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="request-priority">How urgent</Label>
              <select
                id="request-priority"
                name="priority"
                defaultValue="medium"
                className={selectClass}
              >
                {Constants.public.Enums.priority.map((value) => (
                  <option key={value} value={value}>
                    {PRIORITY_LABELS[value]}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                A first read follows automatically — this is just your sense of
                it.
              </p>
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="request-photos">
              Photos{" "}
              <span className="font-normal text-muted-foreground">
                (up to {MAINTENANCE_PHOTO_LIMIT})
              </span>
            </Label>

            {photos.length > 0 ? (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {photos.map((photo) => (
                  <li
                    key={photo.id}
                    className="relative aspect-square overflow-hidden rounded-lg border border-border bg-muted bg-cover bg-center"
                    style={{ backgroundImage: `url(${photo.url})` }}
                  >
                    <span className="sr-only">{photo.file.name}</span>
                    <button
                      type="button"
                      onClick={() => removePhoto(photo.id)}
                      className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-background/90 text-foreground shadow-sm transition-colors hover:bg-background"
                    >
                      <X className="size-3.5" />
                      <span className="sr-only">Remove {photo.file.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {photos.length < MAINTENANCE_PHOTO_LIMIT ? (
              <label
                htmlFor="request-photos"
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted-foreground transition-colors hover:border-cedar hover:text-foreground"
              >
                <Camera className="size-4" />
                {photos.length === 0
                  ? "Add a photo — it is usually worth more than the description"
                  : "Add another photo"}
              </label>
            ) : null}
            <input
              id="request-photos"
              name="photo_files"
              type="file"
              accept={MAINTENANCE_PHOTO_ACCEPT}
              multiple
              onChange={addPhotos}
              className="sr-only"
            />
            <p className="text-xs text-muted-foreground">
              Resized on your device before upload, so this works on mobile data.
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={pending} className="w-full">
            <Send data-icon="inline-start" />
            {pending ? "Submitting…" : "Submit request"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
