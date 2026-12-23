import type { Metadata } from "next";
import { Leads } from "../leads/queue";

export const metadata: Metadata = { title: "Pipeline" };

export default async function Page({ searchParams }: PageProps<"/app/pipeline">) {
  return <Leads pipeline query={await searchParams} />;
}
