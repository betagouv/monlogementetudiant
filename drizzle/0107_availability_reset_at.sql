ALTER TABLE "accommodation" ADD COLUMN "availability_reset_at" timestamp with time zone;--> statement-breakpoint
UPDATE "accommodation" AS a
SET "availability_reset_at" = reset."last_reset_at"
FROM (
  SELECT acc."id", max(log."created_at") AS "last_reset_at"
  FROM "accommodation" AS acc
  JOIN "activity_log" AS log
    ON log."owner_id" = acc."owner_id"
    AND log."action" = 'accommodation.availability_auto_reset'
    AND log."metadata"->>'slug' = acc."slug"
  GROUP BY acc."id"
) AS reset
WHERE a."id" = reset."id"
  AND NOT EXISTS (
    SELECT 1 FROM "accommodation_typology" AS t
    WHERE t."accommodation_id" = a."id" AND t."nb_available" IS NOT NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM "activity_log" AS later
    WHERE later."owner_id" = a."owner_id"
      AND later."metadata"->>'slug' = a."slug"
      AND later."created_at" > reset."last_reset_at"
      AND (
        later."action" = 'accommodation.availability_confirmed'
        OR (
          later."action" IN ('accommodation.availability_updated', 'accommodation.updated')
          AND EXISTS (
            SELECT 1 FROM jsonb_each(coalesce(later."metadata"->'diff', '{}'::jsonb)) AS change
            WHERE change.key LIKE 'typologies.%.nbAvailable'
          )
        )
      )
  );--> statement-breakpoint
SET CONSTRAINTS ALL IMMEDIATE;
