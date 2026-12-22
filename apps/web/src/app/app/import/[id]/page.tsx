import { importStatus } from "@leadops/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { isUuid } from "@/lib/uuid";
import { ImportProgress } from "./progress";

export const metadata: Metadata = { title: "Import" };

export default async function Page({ params }: PageProps<"/app/import/[id]">) {
  const [d, { id }] = await Promise.all([authorizeRequest("leads.write"), params]);
  const status = d.ok && isUuid(id) ? await importStatus(getDb(), d.actor, id) : null;
  if (!status) notFound();
  return (
    <>
      <Link className="text-sm underline" href="/app/import">
        ← Add or import
      </Link>
      <ImportProgress initial={JSON.parse(JSON.stringify(status))} />
    </>
  );
}
