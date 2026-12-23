import { MAX_QUEUE_PAGE, queue, queueTotal } from "@leadops/db";
import { can, SALES_STAGES } from "@leadops/domain";
import { notFound } from "next/navigation";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { List } from "./list";
import { VIEWS } from "./views";

type Query = Record<string, string | string[] | undefined>;

/** The URL holds the whole list state, so links, reloads and the Back button keep filters. */
export async function Leads({ pipeline = false, query }: { pipeline?: boolean; query: Query }) {
  const d = await authorizeRequest("leads.read");
  if (!d.ok) notFound();
  const read = (key: string) => (typeof query[key] === "string" ? query[key] : "");
  const choices: readonly string[] = pipeline ? SALES_STAGES : Object.keys(VIEWS);
  const asked = read(pipeline ? "stage" : "view");
  const filter = choices.includes(asked) ? asked : (choices[0] ?? "");
  const q = read("q").trim().slice(0, 120);
  const page = Math.min(Math.max(Number.parseInt(read("page"), 10) || 1, 1), MAX_QUEUE_PAGE + 1);
  const [view, stage] = pipeline ? ["", filter] : [filter, ""];
  const [rows, count] = await Promise.all([
    queue(getDb(), d.actor, view, q, page - 1, stage),
    queueTotal(getDb(), d.actor, view, q, stage),
  ]);
  return (
    <List
      rows={rows}
      {...count}
      filter={filter}
      q={q}
      page={page}
      lastPage={rows.length <= 20 || page > MAX_QUEUE_PAGE}
      pipeline={pipeline}
      write={can(d.actor.role, "leads.write")}
    />
  );
}
