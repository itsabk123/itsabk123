import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildReport, parseRange, reportToCsv } from "@/lib/reports";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorised", { status: 401 });
  const u = new URL(req.url);
  const { start, end } = parseRange(u.searchParams.get("from") ?? undefined, u.searchParams.get("to") ?? undefined);
  const csv = reportToCsv(await buildReport(user.id, start, end));
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="report-${start.toISOString().slice(0, 10)}-${end.toISOString().slice(0, 10)}.csv"` } });
}
