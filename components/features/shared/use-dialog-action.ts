"use client";
/**
 * Dialog form plumbing (T031/T032/T037).
 *
 * A dialog needs to know when its action succeeded so it can close — which
 * `useActionState` cannot tell you without a state-setting effect (React
 * Compiler rightly rejects that). So the submit is driven straight through a
 * transition: capture the FormData, await the server action, then either close
 * or show the message it returned. `preventDefault` also stops React's
 * post-action form reset, so a rejected edit keeps everything the user typed.
 */
import * as React from "react";

import type { ActionState } from "@/lib/utils/form";

export function useDialogAction(
  action: (formData: FormData) => Promise<ActionState>,
  onSuccess: () => void,
) {
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await action(formData);
      if (result.ok) {
        setError(null);
        onSuccess();
      } else {
        setError(result.error ?? "Something went wrong. Try again.");
      }
    });
  }

  return { onSubmit, pending, error };
}
