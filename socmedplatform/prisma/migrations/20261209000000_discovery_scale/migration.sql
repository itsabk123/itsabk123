-- AlterTable
ALTER TABLE "Profile" ADD COLUMN     "engagementAvg" DOUBLE PRECISION,
ADD COLUMN     "reachMax" INTEGER;

-- CreateIndex
CREATE INDEX "Profile_type_status_reachMax_idx" ON "Profile"("type", "status", "reachMax");

-- CreateIndex
CREATE INDEX "Profile_type_status_lastActiveAt_idx" ON "Profile"("type", "status", "lastActiveAt");


-- Backfill the denormalised sort columns for existing profiles.
UPDATE "Profile" p SET
  "reachMax" = (
    SELECT LEAST(NULLIF(MAX(v), 0), 2000000000)::int FROM (
      SELECT COALESCE(s.followers, 0) AS v FROM "SocialAccount" s WHERE s."profileId" = p.id
      UNION ALL
      SELECT m.value::bigint FROM "MetricRecord" m WHERE m."profileId" = p.id AND (m.key LIKE '%downloads%' OR m.key LIKE '%listens%' OR m.key LIKE '%views%')
    ) t
  ),
  "engagementAvg" = (SELECT AVG(s."engagementRate") FROM "SocialAccount" s WHERE s."profileId" = p.id AND s."engagementRate" IS NOT NULL);
