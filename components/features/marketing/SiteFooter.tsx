import Link from "next/link";

/**
 * Footer (T079).
 *
 * The documents listed here are the ones a reviewer actually wants: the
 * manual, the specification, the schema, and the five rules the build is held
 * to. They live in the repository, so they are links only when the deployment
 * knows where the repository is (`NEXT_PUBLIC_REPO_URL`). Without it they are
 * still listed, with their paths, because a dead link is worse than a path.
 */

const DOCS: Array<{ path: string; label: string; note: string }> = [
  {
    path: "USER_MANUAL.md",
    label: "User manual",
    note: "Design, architecture, and how it works",
  },
  { path: "README.md", label: "Read me", note: "Run it in two commands" },
  {
    path: "specs/001-homeos-mvp/spec.md",
    label: "Specification",
    note: "8 user stories, 38 requirements",
  },
  {
    path: "specs/001-homeos-mvp/plan.md",
    label: "Implementation plan",
    note: "Stack, structure, milestones",
  },
  {
    path: "specs/001-homeos-mvp/data-model.md",
    label: "Data model",
    note: "Every table, enum, and RLS policy",
  },
  {
    path: ".specify/memory/constitution.md",
    label: "Constitution",
    note: "The five rules the build is held to",
  },
];

function docHref(path: string): string | null {
  const base = process.env.NEXT_PUBLIC_REPO_URL;
  if (!base) return null;
  return `${base.replace(/\/$/, "")}/blob/main/${path}`;
}

export function SiteFooter() {
  return (
    <footer className="border-t border-espresso/12 bg-plaster">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-10 lg:py-20">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-16">
          <div>
            <p className="font-heading text-xl font-semibold tracking-[-0.02em]">
              Home<span className="text-cedar">OS</span>
            </p>
            <p className="mt-2 max-w-[34ch] text-[0.92rem] leading-relaxed text-espresso/65">
              One app for your home and rentals. Built as a portfolio project —
              the source, the specification, and the reasoning are all open.
            </p>
            <p className="mt-5 text-[0.82rem] text-espresso/65">
              Next.js and React on Vercel · Supabase Postgres, Auth, Storage and
              Realtime · Claude for extraction, triage and the assistant.
            </p>
          </div>

          <div className="grid gap-8 sm:grid-cols-2">
            <div>
              <h2 className="text-[0.75rem] tracking-[0.12em] text-espresso/65 uppercase">
                In the repository
              </h2>
              <ul className="mt-4 space-y-3">
                {DOCS.map((doc) => {
                  const href = docHref(doc.path);
                  return (
                    <li key={doc.path}>
                      {href ? (
                        <a
                          href={href}
                          className="text-[0.92rem] font-medium text-espresso underline decoration-espresso/25 underline-offset-4 transition-colors hover:text-cedar hover:decoration-cedar"
                        >
                          {doc.label}
                        </a>
                      ) : (
                        <span className="text-[0.92rem] font-medium text-espresso">
                          {doc.label}
                        </span>
                      )}
                      <span className="block text-[0.78rem] text-espresso/65">
                        {href ? doc.note : `${doc.note} — ${doc.path}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div>
              <h2 className="text-[0.75rem] tracking-[0.12em] text-espresso/65 uppercase">
                Get in
              </h2>
              <ul className="mt-4 space-y-3">
                <li>
                  <form action="/api/demo/login" method="post">
                    <input type="hidden" name="persona" value="owner" />
                    <button
                      type="submit"
                      className="text-[0.92rem] font-medium text-espresso underline decoration-espresso/25 underline-offset-4 transition-colors hover:text-cedar hover:decoration-cedar"
                    >
                      Try the live demo
                    </button>
                  </form>
                  <span className="block text-[0.78rem] text-espresso/65">
                    A furnished world, rebuilt nightly
                  </span>
                </li>
                <li>
                  <Link
                    href="/signup"
                    className="text-[0.92rem] font-medium text-espresso underline decoration-espresso/25 underline-offset-4 transition-colors hover:text-cedar hover:decoration-cedar"
                  >
                    Create an account
                  </Link>
                </li>
                <li>
                  <Link
                    href="/login"
                    className="text-[0.92rem] font-medium text-espresso underline decoration-espresso/25 underline-offset-4 transition-colors hover:text-cedar hover:decoration-cedar"
                  >
                    Sign in
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
