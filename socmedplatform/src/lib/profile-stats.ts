import "server-only";
import { db } from "./db";

/** Recomputes the denormalised sort columns (reachMax, engagementAvg) for one profile. Call after any channel/metric change. */
export async function refreshProfileStats(profileId: string) {
  const [soc, met] = await Promise.all([
    db.socialAccount.findMany({ where: { profileId }, select: { followers: true, engagementRate: true } }),
    db.metricRecord.findMany({ where: { profileId, OR: [{ key: { contains: "downloads" } }, { key: { contains: "listens" } }, { key: { contains: "views" } }] }, select: { value: true } }),
  ]);
  const reach = Math.max(0, ...soc.map((s) => s.followers ?? 0), ...met.map((m) => m.value));
  const ers = soc.map((s) => s.engagementRate).filter((v): v is number => typeof v === "number");
  await db.profile.update({ where: { id: profileId }, data: { reachMax: reach > 0 ? Math.min(Math.round(reach), 2_000_000_000) : null, engagementAvg: ers.length ? ers.reduce((a, b) => a + b, 0) / ers.length : null } });
}
