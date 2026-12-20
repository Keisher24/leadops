import type { RecentSubmission } from "@leadops/db";
import { DELIVERY_STATUS_STAFF_LABELS, type DeliveryStatus } from "@leadops/domain";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { RetryDeliveryButton } from "./retry-delivery-button";

const VARIANT: Record<DeliveryStatus, "secondary" | "success" | "destructive" | "warning" | "outline"> = {
  queued: "secondary",
  accepted: "success",
  delivered: "success",
  failed: "destructive",
  needs_review: "warning",
  skipped_duplicate: "outline",
};

const RETRYABLE: DeliveryStatus[] = ["failed", "needs_review"];

function GuideStatus({ delivery }: { delivery: RecentSubmission["delivery"] }) {
  if (!delivery) return <span className="text-muted-foreground">No guide requested</span>;
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={VARIANT[delivery.status]}>{DELIVERY_STATUS_STAFF_LABELS[delivery.status]}</Badge>
        {delivery.simulated && <Badge variant="outline">Simulated</Badge>}
      </div>
      {delivery.lastErrorCode && (
        <span className="font-mono text-xs text-muted-foreground">{delivery.lastErrorCode}</span>
      )}
    </div>
  );
}

function LeadCell({ row }: { row: RecentSubmission }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 font-medium">
        <span className="break-words">{row.fullName}</span>
        {row.identityConflict && <Badge variant="warning">Identity conflict</Badge>}
      </div>
      <div className="text-xs text-muted-foreground">
        {row.company ?? "No company"}
        {row.campaignName && ` · ${row.campaignName}`}
      </div>
    </>
  );
}

export function RecentSubmissions({
  rows,
  canRetry,
  relative,
  campaignPath,
}: {
  rows: RecentSubmission[];
  canRetry: boolean;
  relative: (date: Date) => string;
  campaignPath: string | null;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent submissions</CardTitle>
        <CardDescription>
          Latest funnel submissions and the state of each guide email. "Accepted" means the mail provider took
          the message, not that it reached the inbox.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No submissions yet</EmptyTitle>
              <EmptyDescription>
                {campaignPath ? (
                  <>
                    Submit the public form at <span className="font-mono">{campaignPath}</span> and it appears
                    here immediately.
                  </>
                ) : (
                  "Submissions appear here as soon as a campaign form is completed."
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            {/* Phones: stacked cards so the delivery status is visible without scrolling. */}
            <ul
              className="flex flex-col divide-y rounded-lg border md:hidden"
              aria-label="Recent submissions"
            >
              {rows.map((r) => (
                <li key={r.submissionId} className="flex flex-col gap-2 p-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <LeadCell row={r} />
                    </div>
                    <time
                      dateTime={r.submittedAt.toISOString()}
                      className="shrink-0 text-xs text-muted-foreground tabular-nums"
                    >
                      {relative(r.submittedAt)}
                    </time>
                  </div>
                  <div className="flex items-end justify-between gap-3">
                    <GuideStatus delivery={r.delivery} />
                    {canRetry && r.delivery && RETRYABLE.includes(r.delivery.status) && (
                      <RetryDeliveryButton deliveryId={r.delivery.id} leadName={r.fullName} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <table className="hidden w-full text-sm md:table">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Lead
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Submitted
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Guide email
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.submissionId} className="border-b align-top last:border-0">
                    <td className="py-2 pr-3">
                      <LeadCell row={r} />
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground tabular-nums">
                      <time dateTime={r.submittedAt.toISOString()} title={r.submittedAt.toISOString()}>
                        {relative(r.submittedAt)}
                      </time>
                    </td>
                    <td className="py-2 pr-3">
                      <GuideStatus delivery={r.delivery} />
                    </td>
                    <td className="py-2 text-right">
                      {canRetry && r.delivery && RETRYABLE.includes(r.delivery.status) && (
                        <RetryDeliveryButton deliveryId={r.delivery.id} leadName={r.fullName} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
