import Link from "next/link";

// Centered auth chrome (T018). Renders without any Supabase env — pages in
// this group never touch the database at render time.
export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-plaster px-4 py-10 text-espresso">
      <Link
        href="/"
        className="mb-8 font-heading text-2xl font-semibold tracking-tight"
      >
        Home<span className="text-cedar">OS</span>
      </Link>
      <div className="w-full max-w-sm">{children}</div>
      <p className="mt-8 text-xs text-muted-foreground">
        One app for your home and rentals.
      </p>
    </main>
  );
}
