import "server-only";
import { getPublishedFunnel } from "@leadops/db";
import { cache } from "react";
import { getDb } from "./db";

/** Request-scoped cache so layout, metadata and page share one lookup. */
export const loadFunnel = cache((slug: string) => getPublishedFunnel(getDb(), slug));
