-- Rival-gap stream B: shared schema additions for all streams plus the
-- flag, group, notification, AI, CAPTCHA and import-job tables.
-- Additive only. No payment tables: that gap was excluded by the user.

ALTER TABLE "user" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE "user" ADD COLUMN "hour_format" INTEGER NOT NULL DEFAULT 24;

ALTER TABLE "api_key" ADD COLUMN "team_id" UUID;
ALTER TABLE "api_key" ADD COLUMN "scopes" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "api_key" ADD COLUMN "resource" JSONB NOT NULL DEFAULT '{}';
CREATE INDEX "api_key_team_id_idx" ON "api_key"("team_id");
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_team_id_fkey"
  FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "session" ADD COLUMN "isp" TEXT;
ALTER TABLE "session" ADD COLUMN "organization" TEXT;
ALTER TABLE "session" ADD COLUMN "usage_type" TEXT;
ALTER TABLE "session" ADD COLUMN "connection_type" TEXT;
ALTER TABLE "session" ADD COLUMN "channel" TEXT;

ALTER TABLE "website_event" ADD COLUMN "dns_ms" DOUBLE PRECISION;
ALTER TABLE "website_event" ADD COLUMN "tls_ms" DOUBLE PRECISION;
ALTER TABLE "website_event" ADD COLUMN "connect_ms" DOUBLE PRECISION;
ALTER TABLE "website_event" ADD COLUMN "response_ms" DOUBLE PRECISION;
ALTER TABLE "website_event" ADD COLUMN "render_ms" DOUBLE PRECISION;
ALTER TABLE "website_event" ADD COLUMN "dom_load_ms" DOUBLE PRECISION;
ALTER TABLE "website_event" ADD COLUMN "full_load_ms" DOUBLE PRECISION;

ALTER TABLE "pulse_site_setting" ADD COLUMN "tracker_config" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "pulse_site_setting" ADD COLUMN "bot_config" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "segment" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'website';
ALTER TABLE "segment" ADD COLUMN "team_id" UUID;
CREATE INDEX "segment_team_id_scope_idx" ON "segment"("team_id", "scope");
ALTER TABLE "segment" ADD CONSTRAINT "segment_team_id_fkey"
  FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "error_issue" ADD COLUMN "regressed_at" TIMESTAMP(3);

CREATE TABLE "pulse_bot_event" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'bot', "reason" TEXT NOT NULL DEFAULT '',
  "user_agent" TEXT, "url_path" TEXT, "hostname" TEXT, "country" TEXT,
  "asn" TEXT, "score" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pulse_bot_event_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pulse_bot_event_website_id_created_at_idx" ON "pulse_bot_event"("website_id", "created_at");
CREATE INDEX "pulse_bot_event_website_id_category_created_at_idx" ON "pulse_bot_event"("website_id", "category", "created_at");
ALTER TABLE "pulse_bot_event" ADD CONSTRAINT "pulse_bot_event_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_feature_flag" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "key" TEXT NOT NULL,
  "name" TEXT NOT NULL, "description" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "rollout_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "variants" JSONB NOT NULL DEFAULT '[]', "targeting" JSONB NOT NULL DEFAULT '[]',
  "remote_config" JSONB NOT NULL DEFAULT '{}', "conversion_event" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_feature_flag_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_feature_flag_website_id_key_key" ON "pulse_feature_flag"("website_id", "key");
CREATE INDEX "pulse_feature_flag_website_id_enabled_idx" ON "pulse_feature_flag"("website_id", "enabled");
ALTER TABLE "pulse_feature_flag" ADD CONSTRAINT "pulse_feature_flag_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_flag_exposure" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "flag_id" UUID NOT NULL,
  "flag_key" TEXT NOT NULL, "subject_id" TEXT NOT NULL, "variant" TEXT NOT NULL,
  "converted" BOOLEAN NOT NULL DEFAULT false, "properties" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_flag_exposure_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_flag_exposure_flag_id_subject_id_key" ON "pulse_flag_exposure"("flag_id", "subject_id");
CREATE INDEX "pulse_flag_exposure_website_id_flag_key_created_at_idx" ON "pulse_flag_exposure"("website_id", "flag_key", "created_at");
ALTER TABLE "pulse_flag_exposure" ADD CONSTRAINT "pulse_flag_exposure_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pulse_flag_exposure" ADD CONSTRAINT "pulse_flag_exposure_flag_id_fkey"
  FOREIGN KEY ("flag_id") REFERENCES "pulse_feature_flag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_group" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL,
  "group_type" TEXT NOT NULL DEFAULT 'company', "group_key" TEXT NOT NULL,
  "name" TEXT, "properties" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_group_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_group_website_id_group_type_group_key_key" ON "pulse_group"("website_id", "group_type", "group_key");
CREATE INDEX "pulse_group_website_id_group_type_idx" ON "pulse_group"("website_id", "group_type");
ALTER TABLE "pulse_group" ADD CONSTRAINT "pulse_group_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_group_member" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "group_id" UUID NOT NULL,
  "distinct_id" TEXT NOT NULL, "properties" JSONB NOT NULL DEFAULT '{}',
  "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_group_member_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_group_member_group_id_distinct_id_key" ON "pulse_group_member"("group_id", "distinct_id");
CREATE INDEX "pulse_group_member_website_id_distinct_id_idx" ON "pulse_group_member"("website_id", "distinct_id");
ALTER TABLE "pulse_group_member" ADD CONSTRAINT "pulse_group_member_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pulse_group_member" ADD CONSTRAINT "pulse_group_member_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "pulse_group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_profile_counter" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "distinct_id" TEXT NOT NULL,
  "key" TEXT NOT NULL, "value" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_profile_counter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_profile_counter_website_id_distinct_id_key_key" ON "pulse_profile_counter"("website_id", "distinct_id", "key");
CREATE INDEX "pulse_profile_counter_website_id_key_value_idx" ON "pulse_profile_counter"("website_id", "key", "value");
ALTER TABLE "pulse_profile_counter" ADD CONSTRAINT "pulse_profile_counter_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_notification_rule" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'event', "event_name" TEXT,
  "funnel_steps" JSONB NOT NULL DEFAULT '[]',
  "channel" TEXT NOT NULL DEFAULT 'webhook', "channel_target" TEXT,
  "secret_encrypted" TEXT, "config" JSONB NOT NULL DEFAULT '{}',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "cooldown_minutes" INTEGER NOT NULL DEFAULT 0, "last_fired_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_notification_rule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pulse_notification_rule_website_id_enabled_kind_idx" ON "pulse_notification_rule"("website_id", "enabled", "kind");
ALTER TABLE "pulse_notification_rule" ADD CONSTRAINT "pulse_notification_rule_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_notification_log" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "rule_id" UUID NOT NULL,
  "status" TEXT NOT NULL, "delivered" BOOLEAN NOT NULL DEFAULT false,
  "message" TEXT NOT NULL DEFAULT '', "payload" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pulse_notification_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pulse_notification_log_website_id_created_at_idx" ON "pulse_notification_log"("website_id", "created_at");
CREATE INDEX "pulse_notification_log_rule_id_created_at_idx" ON "pulse_notification_log"("rule_id", "created_at");
ALTER TABLE "pulse_notification_log" ADD CONSTRAINT "pulse_notification_log_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pulse_notification_log" ADD CONSTRAINT "pulse_notification_log_rule_id_fkey"
  FOREIGN KEY ("rule_id") REFERENCES "pulse_notification_rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_ai_generation" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "distinct_id" TEXT,
  "session_id" TEXT, "provider" TEXT, "model" TEXT NOT NULL,
  "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
  "completion_tokens" INTEGER NOT NULL DEFAULT 0,
  "total_tokens" INTEGER NOT NULL DEFAULT 0,
  "cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0, "latency_ms" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'ok', "error" TEXT, "trace_id" TEXT,
  "properties" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pulse_ai_generation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pulse_ai_generation_website_id_created_at_idx" ON "pulse_ai_generation"("website_id", "created_at");
CREATE INDEX "pulse_ai_generation_website_id_model_created_at_idx" ON "pulse_ai_generation"("website_id", "model", "created_at");
CREATE INDEX "pulse_ai_generation_website_id_distinct_id_created_at_idx" ON "pulse_ai_generation"("website_id", "distinct_id", "created_at");
ALTER TABLE "pulse_ai_generation" ADD CONSTRAINT "pulse_ai_generation_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_captcha_project" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "name" TEXT NOT NULL,
  "site_key" TEXT NOT NULL, "secret_hash" TEXT NOT NULL,
  "difficulty" INTEGER NOT NULL DEFAULT 18,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "allowed_origins" JSONB NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_captcha_project_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_captcha_project_site_key_key" ON "pulse_captcha_project"("site_key");
CREATE INDEX "pulse_captcha_project_website_id_idx" ON "pulse_captcha_project"("website_id");
ALTER TABLE "pulse_captcha_project" ADD CONSTRAINT "pulse_captcha_project_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_captcha_challenge" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "project_id" UUID NOT NULL,
  "challenge" TEXT NOT NULL, "difficulty" INTEGER NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0, "expires_at" TIMESTAMP(3) NOT NULL,
  "solved_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pulse_captcha_challenge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pulse_captcha_challenge_challenge_key" ON "pulse_captcha_challenge"("challenge");
CREATE INDEX "pulse_captcha_challenge_website_id_created_at_idx" ON "pulse_captcha_challenge"("website_id", "created_at");
CREATE INDEX "pulse_captcha_challenge_project_id_created_at_idx" ON "pulse_captcha_challenge"("project_id", "created_at");
ALTER TABLE "pulse_captcha_challenge" ADD CONSTRAINT "pulse_captcha_challenge_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pulse_captcha_challenge" ADD CONSTRAINT "pulse_captcha_challenge_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "pulse_captcha_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pulse_import_job" (
  "id" UUID NOT NULL, "website_id" UUID NOT NULL, "source" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending', "file_hash" TEXT,
  "rows_total" INTEGER NOT NULL DEFAULT 0,
  "rows_imported" INTEGER NOT NULL DEFAULT 0,
  "rows_skipped" INTEGER NOT NULL DEFAULT 0,
  "errors" JSONB NOT NULL DEFAULT '[]', "payload" JSONB NOT NULL DEFAULT '{}',
  "attempts" INTEGER NOT NULL DEFAULT 0, "last_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pulse_import_job_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pulse_import_job_website_id_created_at_idx" ON "pulse_import_job"("website_id", "created_at");
CREATE INDEX "pulse_import_job_website_id_status_idx" ON "pulse_import_job"("website_id", "status");
ALTER TABLE "pulse_import_job" ADD CONSTRAINT "pulse_import_job_website_id_fkey"
  FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
