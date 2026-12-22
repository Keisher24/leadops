"use server";
import { addRows, change, followUp, MAX_QUEUE_PAGE, queue, queueTotal, reserve } from "@leadops/db";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isSameOrigin } from "@/lib/authz";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";

async function staff(write = false) {
  const d = await authorizeRequest(write ? "leads.write" : "leads.read");
  if (!d.ok || (write && !isSameOrigin(await headers(), env().APP_URL))) notFound();
  return d.actor;
}
export async function find(view: string, q: string, page: number, stage: string) {
  if (
    ![view, q, stage].every((x) => typeof x === "string" && x.length <= 120) ||
    !Number.isInteger(page) ||
    page < 0 ||
    page > MAX_QUEUE_PAGE
  )
    notFound();
  const a = await staff();
  const [rows, count] = await Promise.all([
    queue(getDb(), a, view, q, page, stage),
    queueTotal(getDb(), a, view, q, stage),
  ]);
  return { rows, ...count };
}
export async function update(id: string, version: number, data: FormData) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) notFound();
  const [kind = "", value = ""] = String(data.get("action")).split("|");
  const ok = await change(
    getDb(),
    await staff(true),
    id,
    version,
    kind,
    value,
    String(data.get("note") ?? ""),
  );
  revalidatePath("/app", "layout");
  redirect(`/app/leads/${id}${ok ? "?saved=1" : "?error=1"}`);
}
export async function create(row: Record<string, string>) {
  const error = await addRows(getDb(), await staff(true), [row], "manual");
  if (!error) revalidatePath("/app", "layout");
  return error;
}

export async function work(id: string, version: number, zone: string, data: FormData) {
  if (
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
    typeof zone !== "string" ||
    !Number.isSafeInteger(version)
  )
    notFound();
  const a = await staff(true);
  const action = String(data.get("operation"));
  const book = action === "reserve";
  const ok = book
    ? await reserve(getDb(), a, id, version, String(data.get("slot")), zone, data.get("agreement") === "yes")
    : await followUp(
        getDb(),
        a,
        id,
        version,
        action,
        String(data.get("when") ?? ""),
        zone,
        String(data.get("reason") ?? ""),
      );
  revalidatePath("/app", "layout");
  redirect(`/app/leads/${id}?${ok ? "saved=1" : book ? "error=slot" : "error=task"}`);
}
