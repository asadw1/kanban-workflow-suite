/**
 * @file loading-state.tsx
 * @description Accessible loading placeholder. Announces itself to assistive technology as a
 * status region and shows skeleton bars for sighted users, so a screen is never blank while it
 * waits for the session or data. Presentational only.
 */
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/shared/utils/cn";

/** Props for {@link LoadingState}. */
export interface LoadingStateProps {
  /** What is loading, announced to screen readers, for example "Checking your session". */
  label: string;
  /** Number of skeleton bars; defaults to 3. */
  lines?: number;
  /** Extra classes for layout adjustments by the caller. */
  className?: string;
}

/**
 * Renders a busy status region with skeleton lines.
 *
 * @param props - See {@link LoadingStateProps}.
 * @returns The loading element.
 */
export function LoadingState({ label, lines = 3, className }: LoadingStateProps) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={cn("grid gap-3", className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className="h-4 w-full" />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
