import { can } from "@leadops/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { authorizeRequest } from "@/lib/server/actor";
import { CsvImport } from "./csv-import";
import { Intake } from "./intake";

export const metadata: Metadata = { title: "Add or import leads" };

export default async function Page() {
  const d = await authorizeRequest("leads.write");
  if (!d.ok) notFound();
  return (
    <Intake canExport={can(d.actor.role, "leads.export")}>
      <CsvImport />
    </Intake>
  );
}
