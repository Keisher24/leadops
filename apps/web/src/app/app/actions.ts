"use server";
import { addRows, type CallDecision, change, decideCall, followUp, requestCall, reserve } from "@leadops/db";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isSameOrigin } from "@/lib/authz";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";

async function staff() {
  const d = await authorizeRequest("leads.write");
  if (!d.ok || !isSameOrigin(await headers(), env().APP_URL)) notFound();
  return d.actor;
}
export async function update(id: string, version: number, data: FormData) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) notFound();
  const [kind = "", value = ""] = String(data.get("action")).split("|");
  const ok = await change(getDb(), await staff(), id, version, kind, value, String(data.get("note") ?? ""));
  revalidatePath("/app", "layout");
  redirect(`/app/leads/${id}${ok ? "?saved=1" : "?error=1"}`);
}
export async function create(row: Record<string, string>) {
  const error = await addRows(getDb(), await staff(), [row], "manual");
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
  const a = await staff();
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

export async function askForCall(leadId: string, data: FormData) {
  const id = await requestCall(getDb(), await staff(), leadId, String(data.get("scenario") ?? ""));
  revalidatePath("/app", "layout");
  redirect(id ? `/app/voice/${id}` : `/app/leads/${encodeURIComponent(leadId)}?error=call`);
}
export async function decide(id: string, decision: CallDecision) {
  const ok = await decideCall(getDb(), await staff(), id, decision);
  revalidatePath("/app", "layout");
  redirect(`/app/voice/${encodeURIComponent(id)}${ok ? "" : "?error=1"}`);
}
