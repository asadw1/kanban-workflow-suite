/**
 * @file page.tsx
 * @description `/login` route. Thin by rule: it reads the `next` query parameter on the server
 * and renders the container; all behaviour lives in `components/auth`.
 */
import { LoginContainer } from "@/components/auth/login-container";
import { firstQueryValue, type SearchParams } from "@/shared/utils/search-params";

/** Document metadata for the sign-in page. */
export const metadata = { title: "Sign in | Kanban Suite" };

/**
 * Sign-in page.
 *
 * @param props.searchParams - Promise of the URL query (async in Next.js 15).
 * @returns The sign-in container.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { next } = await searchParams;
  return <LoginContainer next={firstQueryValue(next)} />;
}
