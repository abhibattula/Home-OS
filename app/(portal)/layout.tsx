// Pass-through shell — the scoped portal chrome and membership guard land in
// M1 (T022). Unauthenticated access is already redirected to /login by the
// root middleware.
export default function PortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
