import { can } from "@leadops/domain";
import { notFound } from "next/navigation";
import { authorizeRequest } from "@/lib/server/actor";
import { find } from "../actions";
import { List } from "./list";
export async function Leads({ pipeline = false }: { pipeline?: boolean }) {
  const d = await authorizeRequest("leads.read");
  if (!d.ok) notFound();
  return (
    <List
      initial={await find("", "", 0, pipeline ? "attempting_contact" : "")}
      pipeline={pipeline}
      write={can(d.actor.role, "leads.write")}
    />
  );
}
export default function Page() {
  return <Leads />;
}
