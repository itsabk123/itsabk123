import { db } from "@/lib/db";
import { requireActing } from "@/lib/access";
import { Empty, Flash, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { setEnquiryStatus } from "./actions";

export default async function Enquiries({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { acting, user } = await requireActing();
  const items = await db.enquiry.findMany({ where: { profileId: acting.id }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <div className="max-w-3xl">
      <PageHeader title="Enquiries" sub={`Messages sent from ${acting.displayName}'s public page. Visitors agreed to share their details with you. Reply by email.`} />
      <Flash sp={sp} />
      {items.length ? (
        <div className="space-y-3">{items.map((e) => (
          <div key={e.id} className={`card-pad space-y-2 text-sm ${e.status === "NEW" ? "border-gold/50" : ""}`}>
            <div className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{e.name}{e.company ? ` · ${e.company}` : ""} · <a className="link" href={`mailto:${e.email}?subject=${encodeURIComponent(`Re: your message to ${acting.displayName}`)}`}>{e.email}</a></span><span className="text-xs text-muted">{formatDateTime(e.createdAt, user.timezone)} · {e.status.toLowerCase()}</span></div>
            <p className="whitespace-pre-line">{e.message}</p>
            <form action={setEnquiryStatus} className="flex gap-2"><input type="hidden" name="id" value={e.id} /><button name="status" value="READ" className="btn-ghost btn-sm">Mark read</button><button name="status" value="CLOSED" className="btn-ghost btn-sm">Close</button></form>
          </div>
        ))}</div>
      ) : <Empty title="No enquiries yet" body="Visitors can contact you from your public profile page." />}
    </div>
  );
}
