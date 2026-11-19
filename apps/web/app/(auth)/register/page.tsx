/**
 * @file page.tsx
 * @description `/register` route. Thin by rule: it reads the `next` query parameter on the
 * server and renders the container; all behaviour lives in `components/auth`.
 */
import { RegisterContainer } from "@/components/auth/register-container";
import { firstQueryValue, type SearchParams } from "@/shared/utils/search-params";

/** Document metadata for the registration page. */
export const metadata = { title: "Create account | Kanban Suite" };

/**
 * Registration page.
 *
 * @param props.searchParams - Promise of the URL query (async in Next.js 15).
 * @returns The registration container.
 */
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { next } = await searchParams;
  return <RegisterContainer next={firstQueryValue(next)} />;
}
