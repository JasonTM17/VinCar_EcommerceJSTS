import { redirect } from "next/navigation";
import { isSafeInternalPath } from "@/lib/formatters";

export default async function RegisterRedirectPage({
  searchParams,
}: {
  searchParams?: Promise<{ next?: string | string[] }>;
}) {
  const params = searchParams ? await searchParams : {};
  const rawNext = typeof params?.next === "string" ? params.next : null;
  const next = isSafeInternalPath(rawNext) ? `&next=${encodeURIComponent(rawNext)}` : "";
  redirect(`/login?tab=register${next}`);
}
