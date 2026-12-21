import { notFound } from "next/navigation";
import { authorizeRequest } from "@/lib/server/actor";
import { Intake } from "./intake";
export default async function Page() {
  if (!(await authorizeRequest("leads.write")).ok) notFound();
  return <Intake />;
}
