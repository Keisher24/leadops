import { phoneCountries } from "@leadops/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApplyForm } from "@/components/funnel/apply-form";
import { loadFunnel } from "@/lib/server/funnel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/f/[slug]/apply">): Promise<Metadata> {
  const funnel = await loadFunnel((await params).slug);
  return { title: funnel ? `Get the guide · ${funnel.workspaceName}` : "Not found" };
}

export default async function ApplyPage({ params }: PageProps<"/f/[slug]/apply">) {
  const { slug } = await params;
  const funnel = await loadFunnel(slug);
  if (!funnel) notFound();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8 md:px-6 md:py-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-sm font-medium text-primary">Free guide: Right fit, right time, right person</h1>
        <p className="text-sm text-muted-foreground">
          A few questions so any follow-up is relevant to you. Only name, email, company and the business
          basics are required.
        </p>
      </div>
      <ApplyForm
        slug={funnel.slug}
        formVersion={funnel.formVersion}
        form={funnel.form}
        phoneCountries={phoneCountries()}
      />
    </div>
  );
}
