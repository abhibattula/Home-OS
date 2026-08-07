import Link from "next/link";

import { signInWithPassword } from "@/lib/db/auth";
import {
  AuthAlerts,
  GoogleSignInButton,
  OrDivider,
} from "@/components/features/auth/auth-form-parts";
import { DemoLoginCard } from "@/components/features/demo/DemoLoginCard";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Login (T018, FR-001). Server-rendered; errors arrive via searchParams from
// the auth server actions. Renders without Supabase env.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : undefined;
  const message =
    typeof params.message === "string" ? params.message : undefined;
  const next = typeof params.next === "string" ? params.next : undefined;
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <div className="grid gap-4">
      {/* Above the sign-in form on purpose: most visitors here are evaluating
          the product, not returning to an account. */}
      <AuthAlerts error={error} message={message} />
      <DemoLoginCard />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Welcome back</CardTitle>
          <CardDescription>Sign in to your properties.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <GoogleSignInButton next={next} from="login" />
          <OrDivider />
          <form action={signInWithPassword} className="grid gap-4">
            {next ? <input type="hidden" name="next" value={next} /> : null}
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
              />
            </div>
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </div>
            <Button type="submit" className="w-full">
              Sign in
            </Button>
          </form>
        </CardContent>
        <CardFooter className="justify-center text-sm text-muted-foreground">
          New here?&nbsp;
          <Link
            href={`/signup${nextQuery}`}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
