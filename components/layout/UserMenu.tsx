"use client";
/**
 * User avatar menu (T021): identity summary + sign-out (server action).
 */
import { LogOut } from "lucide-react";

import { signOut } from "@/lib/db/auth";
import { initials } from "@/lib/utils/format";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function UserMenu({
  name,
  email,
  align = "end",
}: {
  name: string | null;
  email: string | null;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Account menu"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-espresso text-xs font-medium text-plaster outline-none transition-opacity hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {initials(name ?? email)}
          </button>
        }
      />
      <DropdownMenuContent align={align} className="w-56">
        <DropdownMenuLabel>
          <div className="grid gap-0.5">
            <span className="truncate font-medium">{name ?? "Account"}</span>
            {email ? (
              <span className="truncate text-xs font-normal text-muted-foreground">
                {email}
              </span>
            ) : null}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form action={signOut}>
          <DropdownMenuItem
            variant="destructive"
            render={<button type="submit" className="w-full" />}
          >
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
