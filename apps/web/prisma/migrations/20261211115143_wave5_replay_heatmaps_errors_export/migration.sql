-- CreateTable
CREATE TABLE "session_replay" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "chunk_index" INTEGER NOT NULL DEFAULT 0,
    "events" JSONB NOT NULL DEFAULT '[]',
    "event_count" INTEGER NOT NULL DEFAULT 0,
    "url_path" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_replay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_replay_saved" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "website_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_replay_saved_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "heatmap_event" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "url_path" TEXT NOT NULL,
    "event_type" INTEGER NOT NULL,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,
    "page_width" INTEGER,
    "page_height" INTEGER,
    "viewport_width" INTEGER,
    "viewport_height" INTEGER,
    "scroll_pct" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "heatmap_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "error_issue" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "grouping_version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'unresolved',
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "error_issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "error_event" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "session_id" UUID,
    "visit_id" UUID,
    "name" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "frames" JSONB,
    "tags" JSONB,
    "handled" BOOLEAN NOT NULL DEFAULT false,
    "url_path" TEXT,
    "release" TEXT,
    "environment" TEXT,
    "browser" TEXT,
    "os" TEXT,
    "device" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "error_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "error_rate_limit" (
    "website_id" UUID NOT NULL,
    "bucket" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "error_rate_limit_pkey" PRIMARY KEY ("website_id")
);

-- CreateTable
CREATE TABLE "pulse_site_setting" (
    "website_id" UUID NOT NULL,
    "retention_days" INTEGER NOT NULL DEFAULT 0,
    "badge_enabled" BOOLEAN NOT NULL DEFAULT false,
    "badge_token" TEXT,
    "revenue_currency" TEXT NOT NULL DEFAULT 'USD',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_site_setting_pkey" PRIMARY KEY ("website_id")
);

-- CreateTable
CREATE TABLE "pulse_export_job" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "destination" TEXT NOT NULL DEFAULT 'local',
    "format" TEXT NOT NULL DEFAULT 'ndjson',
    "config" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_run_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_export_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_export_log" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "destination" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "rows_exported" INTEGER NOT NULL DEFAULT 0,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "file_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_export_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_import_log" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "rows_imported" INTEGER NOT NULL DEFAULT 0,
    "rows_skipped" INTEGER NOT NULL DEFAULT 0,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_import_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_audit_log" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "username" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "website_id" UUID,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "session_replay_website_id_started_at_idx" ON "session_replay"("website_id", "started_at");

-- CreateIndex
CREATE INDEX "session_replay_website_id_session_id_idx" ON "session_replay"("website_id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_replay_website_id_visit_id_chunk_index_key" ON "session_replay"("website_id", "visit_id", "chunk_index");

-- CreateIndex
CREATE UNIQUE INDEX "session_replay_saved_website_id_visit_id_key" ON "session_replay_saved"("website_id", "visit_id");

-- CreateIndex
CREATE INDEX "heatmap_event_website_id_url_path_created_at_idx" ON "heatmap_event"("website_id", "url_path", "created_at");

-- CreateIndex
CREATE INDEX "heatmap_event_website_id_event_type_created_at_idx" ON "heatmap_event"("website_id", "event_type", "created_at");

-- CreateIndex
CREATE INDEX "error_issue_website_id_status_last_seen_at_idx" ON "error_issue"("website_id", "status", "last_seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "error_issue_website_id_fingerprint_key" ON "error_issue"("website_id", "fingerprint");

-- CreateIndex
CREATE INDEX "error_event_website_id_created_at_idx" ON "error_event"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "error_event_issue_id_created_at_idx" ON "error_event"("issue_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_export_job_website_id_idx" ON "pulse_export_job"("website_id");

-- CreateIndex
CREATE INDEX "pulse_export_log_website_id_created_at_idx" ON "pulse_export_log"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_import_log_website_id_created_at_idx" ON "pulse_import_log"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_audit_log_website_id_created_at_idx" ON "pulse_audit_log"("website_id", "created_at");

-- AddForeignKey
ALTER TABLE "session_replay" ADD CONSTRAINT "session_replay_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_replay_saved" ADD CONSTRAINT "session_replay_saved_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "heatmap_event" ADD CONSTRAINT "heatmap_event_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "error_issue" ADD CONSTRAINT "error_issue_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "error_event" ADD CONSTRAINT "error_event_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "error_event" ADD CONSTRAINT "error_event_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "error_issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_site_setting" ADD CONSTRAINT "pulse_site_setting_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_export_job" ADD CONSTRAINT "pulse_export_job_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_export_log" ADD CONSTRAINT "pulse_export_log_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "pulse_export_job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_import_log" ADD CONSTRAINT "pulse_import_log_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
