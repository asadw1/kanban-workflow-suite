/**
 * @file role-select.tsx
 * @description Picker for an assignable workspace role. Presentational: it offers exactly the
 * roles it is given (the server's `assignableRoles`) and holds no rule of its own.
 */
"use client";

import type { ComponentProps } from "react";
import { AssignableRoleSchema, type AssignableRole } from "shared-types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ROLE_LABELS } from "@/shared/utils/role-label";

/** Props for {@link RoleSelect}; other trigger props (id, aria-*) are passed through. */
export interface RoleSelectProps extends Omit<
  ComponentProps<typeof SelectTrigger>,
  "value" | "onChange" | "children"
> {
  /** Selected role. */
  value: AssignableRole;
  /** Roles to offer, in the order the server sent them. */
  roles: readonly AssignableRole[];
  /** Called with the newly chosen role. */
  onChange: (role: AssignableRole) => void;
}

/**
 * Renders the role picker.
 *
 * @param props - See {@link RoleSelectProps}.
 * @returns The select element.
 */
export function RoleSelect({ value, roles, onChange, disabled, ...trigger }: RoleSelectProps) {
  return (
    <Select
      value={value}
      disabled={disabled}
      // Radix types the value as a string; parsing narrows it without a cast.
      onValueChange={(next) => onChange(AssignableRoleSchema.parse(next))}
    >
      <SelectTrigger {...trigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {roles.map((role) => (
          <SelectItem key={role} value={role}>
            {ROLE_LABELS[role]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
