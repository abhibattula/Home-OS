// Pass-through shell — sidebar, property switcher, and the membership-aware
// auth guard land in M1 (T021). Unauthenticated access is already redirected
// to /login by the root middleware.
export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
