ALTER TABLE "api_key" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'write';
ALTER TABLE "pulse_site_setting" ADD COLUMN "retention_auto_delete" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "pulse_site_setting" ADD COLUMN "status_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "pulse_site_setting" ADD COLUMN "status_slug" TEXT;
CREATE UNIQUE INDEX "pulse_site_setting_status_slug_key" ON "pulse_site_setting"("status_slug");
ALTER TABLE "pulse_import_log" ADD COLUMN "file_hash" TEXT;
CREATE INDEX "pulse_import_log_website_id_file_hash_idx" ON "pulse_import_log"("website_id", "file_hash");
