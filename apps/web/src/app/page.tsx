import { redirect } from "next/navigation";

// The public campaign funnel lives at /f/[slug] (M2); the root sends staff to the workspace.
export default function Home() {
  redirect("/app");
}
