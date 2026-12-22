/** 20 simulated setters paging, filtering and searching the lead queue, then the dashboard. */
import { sql } from "drizzle-orm";
import { arg, BASE, loadDb, machine, PASSWORD, report, sleep, summary } from "./lib";

const { db, close } = loadDb(2);
const seconds = arg("seconds", 60);
const users = arg("users", 20);
const login = await fetch(`${BASE}/api/auth/sign-in/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: new URL(BASE).origin },
  body: JSON.stringify({ email: "setter@demo.leadops.test", password: PASSWORD }),
});
if (!login.ok) throw new Error(`sign-in failed: ${login.status}`);
const cookie = login.headers
  .getSetCookie()
  .map((c) => c.split(";")[0])
  .join("; ");
const paths: Record<string, () => string> = {
  newest: () => "/api/v1/leads",
  hot: () => "/api/v1/leads?view=hot",
  hot_page: () => `/api/v1/leads?view=hot&page=${Math.floor(Math.random() * 20)}`,
  due: () => "/api/v1/leads?view=due",
  review: () => "/api/v1/leads?view=review",
  mine: () => "/api/v1/leads?view=mine",
  stage: () => "/api/v1/leads?stage=attempting_contact",
  search: () => `/api/v1/leads?q=scale.${Math.floor(Math.random() * 90_000)}%40`,
  deepest: () => "/api/v1/leads?page=499",
  page_html: () => "/app/leads",
};
const times: Record<string, number[]> = {};
let failures = 0;
async function hit(name: string, path: string) {
  const start = performance.now();
  const response = await fetch(`${BASE}${path}`, { headers: { cookie } });
  await response.arrayBuffer();
  if (response.status !== 200) failures++;
  const list = times[name] ?? [];
  times[name] = list;
  list.push(performance.now() - start);
}
const names = Object.keys(paths);
const cold: Record<string, number> = {};
for (const name of names) {
  await hit(name, paths[name]?.() ?? "");
  cold[name] = Math.round(times[name]?.pop() ?? 0);
}
const end = Date.now() + seconds * 1000;
await Promise.all(
  Array.from({ length: users }, async (_, u) => {
    await sleep(u * 40);
    for (let i = u; Date.now() < end; i++) {
      const name = names[i % names.length] ?? "newest";
      await hit(name, paths[name]?.() ?? "");
      await sleep(200 + Math.random() * 600);
    }
  }),
);
const list = Object.entries(times);
const warm = Object.fromEntries(list.map(([k, v]) => [k, summary(v)]));
const all = summary(list.flatMap(([, v]) => v));
times.dashboard = [];
for (let i = 0; i < 10; i++) await hit("dashboard", "/app/dashboard");

// Same filters, computed independently of the application's query builder.
const read = async (path: string) =>
  (await (await fetch(`${BASE}${path}`, { headers: { cookie } })).json()) as {
    total: number;
    more: boolean;
    leads: Array<{ id: string; score: number }>;
  };
const truth = (
  await db.execute<{ all: number; hot: number; q: number }>(sql`select count(*)::int as all,
    count(*) filter (where not c.identity_conflict and coalesce(l.override_segment, l.assessment->>'segment') = 'qualified_now')::int as hot,
    count(*) filter (where c.email_normalized like 'scale.123%')::int as q
    from lead l join contact c on c.id = l.contact_id join workspace w on w.id = l.workspace_id where w.slug = 'demo-agency'`)
).rows[0];
const shown = (r: { total: number; more: boolean }) => `${r.total}${r.more ? "+" : ""}`;
const pages = await Promise.all([0, 1, 2, 3].map((p) => read(`/api/v1/leads?view=hot&page=${p}`)));
const ids = pages.flatMap((p) => p.leads.map((l) => l.id));
const scores = pages.flatMap((p) => p.leads.map((l) => l.score));
const again = (await read("/api/v1/leads?view=hot&page=2")).leads.map((l) => l.id);
report("crm", {
  machine: machine(),
  users,
  seconds,
  coldMs: cold,
  overall: all,
  byRequest: warm,
  dashboard: summary(times.dashboard),
  failures,
  correctness: {
    truth,
    shown: {
      all: shown(await read("/api/v1/leads")),
      hot: shown(await read("/api/v1/leads?view=hot")),
      q: shown(await read("/api/v1/leads?q=scale.123")),
    },
    noRepeatsAcrossPages: new Set(ids).size === ids.length,
    sortedByScore: scores.every((s, i) => i === 0 || s <= (scores[i - 1] ?? 101)),
    stable: again.join() === pages[2]?.leads.map((l) => l.id).join(),
  },
});
await close();
