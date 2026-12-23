import type { Metadata } from "next";
import { Leads } from "./queue";

export const metadata: Metadata = { title: "Leads" };

export default async function Page({ searchParams }: PageProps<"/app/leads">) {
  return <Leads query={await searchParams} />;
}
