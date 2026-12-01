/**
 * @file page.tsx
 * @description `/{workspaceSlug}/settings/members` route. Thin by rule: the workspace layout
 * supplies the sign-in guard, the shell and the resolved workspace.
 */
import { MembersContainer } from "@/components/members/members-container";

/**
 * Members settings page.
 *
 * @returns The members container.
 */
export default function MembersPage() {
  return <MembersContainer />;
}
