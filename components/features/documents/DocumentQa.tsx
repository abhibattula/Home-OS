"use client";
/**
 * Ask a question about one document (T047, FR-012).
 *
 * The box is deliberately modest: one question, one answer, and the answer is
 * either quoted from the document or an admission that the document does not
 * say. There is no chat history, because the honest scope here is "what does
 * this paper say", not a conversation — the assistant (US8) is where a
 * conversation belongs.
 *
 * Nothing is persisted. The route reads the document through the caller's own
 * RLS-scoped client, so what can be asked is exactly what can be read.
 */
import * as React from "react";
import { MessageCircleQuestion, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

interface QaResponse {
  answer?: string;
  grounded?: boolean;
  error?: string;
}

const SUGGESTIONS = [
  "What is the notice period?",
  "When does it end?",
  "What is not covered?",
];

export function DocumentQa({
  documentId,
  hasText,
}: {
  documentId: string;
  /** False when nothing has been extracted yet — the box says so instead. */
  hasText: boolean;
}) {
  const [question, setQuestion] = React.useState("");
  const [answer, setAnswer] = React.useState<string | null>(null);
  const [grounded, setGrounded] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  function ask(asked: string) {
    const trimmed = asked.trim();
    if (trimmed.length < 3) {
      setError("Ask a question about this document.");
      return;
    }

    startTransition(async () => {
      setError(null);
      setAnswer(null);
      try {
        const response = await fetch(`/api/documents/${documentId}/qa`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: trimmed }),
        });
        const body = (await response.json()) as QaResponse;
        if (!response.ok || !body.answer) {
          setError(body.error ?? "That question could not be answered.");
          return;
        }
        setAnswer(body.answer);
        setGrounded(body.grounded !== false);
      } catch {
        setError("The answer could not be fetched. Try again.");
      }
    });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    ask(question);
  }

  return (
    <div className="grid gap-3">
      <form onSubmit={onSubmit} className="grid gap-2">
        <Label htmlFor="document-question">Ask about this document</Label>
        <div className="flex flex-wrap gap-2">
          <input
            id="document-question"
            name="question"
            value={question}
            onChange={(event) => setQuestion(event.currentTarget.value)}
            maxLength={500}
            placeholder="What is the late fee?"
            disabled={!hasText}
            className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 md:text-sm dark:bg-input/30"
          />
          <Button type="submit" disabled={pending || !hasText}>
            <Sparkles data-icon="inline-start" />
            {pending ? "Reading…" : "Ask"}
          </Button>
        </div>
      </form>

      {hasText ? (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={pending}
              onClick={() => {
                setQuestion(suggestion);
                ask(suggestion);
              }}
              className="rounded-4xl border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-cedar/40 hover:text-cedar disabled:opacity-60"
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Nothing has been read out of this file yet, so there is nothing to
          answer from.
        </p>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {answer ? (
        <div
          className={
            grounded
              ? "flex gap-2.5 rounded-lg border border-cedar/30 bg-cedar/5 px-3 py-2.5"
              : "flex gap-2.5 rounded-lg border border-dashed border-border px-3 py-2.5"
          }
        >
          <MessageCircleQuestion
            className={
              grounded
                ? "mt-0.5 size-4 shrink-0 text-cedar"
                : "mt-0.5 size-4 shrink-0 text-muted-foreground"
            }
          />
          <p className="text-sm whitespace-pre-line">{answer}</p>
        </div>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Answers come only from this document&apos;s own text. If it does not say,
        HomeOS says so rather than guessing.
      </p>
    </div>
  );
}
