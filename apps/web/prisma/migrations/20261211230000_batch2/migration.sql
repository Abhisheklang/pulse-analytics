ALTER TABLE "session" ADD COLUMN "is_bot" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "website_event" ADD COLUMN "status_code" INTEGER;
ALTER TABLE "annotation" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "annotation" ADD COLUMN "external_id" TEXT;
CREATE UNIQUE INDEX "annotation_website_id_external_id_key" ON "annotation"("website_id", "external_id");
ALTER TABLE "pulse_site_setting" ADD COLUMN "filter_bots" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "pulse_site_setting" ADD COLUMN "deploy_token_hash" TEXT;
ALTER TABLE "pulse_site_setting" ADD COLUMN "deploy_token_created_at" TIMESTAMP(3);
ALTER TABLE "pulse_report_schedule" ADD COLUMN "send_day_of_month" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "pulse_report_schedule" ADD COLUMN "format" TEXT NOT NULL DEFAULT 'text';
CREATE TABLE "pulse_campaign_link" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "medium" TEXT NOT NULL,
    "campaign" TEXT NOT NULL,
    "term" TEXT,
    "content" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "pulse_campaign_link_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pulse_campaign_link_website_id_created_at_idx" ON "pulse_campaign_link"("website_id", "created_at");
ALTER TABLE "pulse_campaign_link" ADD CONSTRAINT "pulse_campaign_link_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
