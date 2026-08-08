import { cn } from "@/lib/utils";

/**
 * A block of paper where something is about to be drawn.
 *
 * Deliberately not a shimmer: this world is flat and has no lighting, so a
 * highlight travelling across a placeholder would be the only specular
 * anything in the application. It is a tonal wash that breathes, and under
 * `prefers-reduced-motion` it simply stops — the block is still the right
 * shape, in the right place, so nothing is lost by holding still.
 */
export function Skeleton({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn(
        "animate-pulse rounded-md bg-foreground/8 motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}
