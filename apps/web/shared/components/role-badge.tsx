/**
 * @file role-badge.tsx
 * @description Display badge for a workspace role. Presentational only: it reflects the role the
 * server sent and never decides what that role may do.
 */
import type { Role } from "shared-types";
import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS } from "@/shared/utils/role-label";

/** Visual weight per role, keyed by the shared `Role` so new roles fail typecheck. */
const ROLE_VARIANTS: Record<Role, "default" | "secondary" | "outline"> = {
  OWNER: "default",
  ADMIN: "secondary",
  MEMBER: "outline",
  VIEWER: "outline",
};

/** Props for {@link RoleBadge}. */
export interface RoleBadgeProps {
  /** Role value from a server DTO. */
  role: Role;
  /** Extra classes for layout adjustments by the caller. */
  className?: string;
}

/**
 * Renders a role as a labelled badge.
 *
 * @param props - See {@link RoleBadgeProps}.
 * @returns The badge element.
 */
export function RoleBadge({ role, className }: RoleBadgeProps) {
  return (
    <Badge variant={ROLE_VARIANTS[role]} className={className}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}
