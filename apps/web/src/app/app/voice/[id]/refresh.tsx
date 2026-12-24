"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page data every two seconds until the call is over. */
export function RefreshWhileOpen({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(timer);
  }, [active, router]);
  return (
    <p role="status" className={active ? "text-muted-foreground" : "sr-only"}>
      {active ? "Calling now. This page updates by itself." : ""}
    </p>
  );
}
