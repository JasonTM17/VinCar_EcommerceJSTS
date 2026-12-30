import { notFound } from "next/navigation";

/**
 * Unmatched `/admin/*` paths. Without this segment the router falls back to the
 * root 404, which is the shopper page: an operator who mistypes an admin URL
 * lands on storefront CTAs in the wrong theme. `notFound()` here renders the
 * admin-scoped `not-found.tsx` inside `AdminShell`.
 *
 * Status note: this segment streams (the shell is a client tree), so Next keeps
 * the HTTP status at 200 once streaming starts — the same soft-404 behaviour the
 * `/admin` tree already had for a thrown `notFound()`. That is acceptable here
 * because `/admin` is noindex and the deliverable is the admin-context UI; a
 * hard 404 would need routing-level handling (`global-not-found`), which
 * bypasses the layout and loses the admin shell.
 */
export default function AdminMissingRoute() {
  notFound();
}
