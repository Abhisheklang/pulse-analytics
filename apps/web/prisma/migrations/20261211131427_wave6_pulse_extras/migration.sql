-- CreateTable
CREATE TABLE "pulse_custom_dashboard" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "layout" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_custom_dashboard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_alert_rule" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "metric" TEXT NOT NULL DEFAULT 'pageviews',
    "condition" TEXT NOT NULL DEFAULT 'spike',
    "threshold" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "window_hours" INTEGER NOT NULL DEFAULT 24,
    "channel" TEXT NOT NULL DEFAULT 'webhook',
    "channel_target" TEXT NOT NULL,
    "channel_secret" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_fired_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_alert_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_alert_log" (
    "id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "fired" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT NOT NULL,
    "current_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "baseline_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "channel" TEXT NOT NULL,
    "delivery_status" TEXT NOT NULL DEFAULT 'not-sent',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_alert_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_report_schedule" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'weekly',
    "channel" TEXT NOT NULL DEFAULT 'email',
    "channel_target" TEXT NOT NULL,
    "channel_secret" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_report_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_report_log" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "summary" JSONB NOT NULL DEFAULT '{}',
    "csv" TEXT NOT NULL DEFAULT '',
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "channel" TEXT NOT NULL,
    "delivery_status" TEXT NOT NULL DEFAULT 'not-sent',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_report_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_webhook_config" (
    "website_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "events" TEXT NOT NULL DEFAULT 'pageview,event',
    "secret" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_webhook_config_pkey" PRIMARY KEY ("website_id")
);

-- CreateTable
CREATE TABLE "pulse_webhook_delivery" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "event_type" INTEGER NOT NULL,
    "event_name" TEXT,
    "url_path" TEXT,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "status" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_webhook_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_uptime_monitor" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "url" TEXT NOT NULL,
    "interval_minutes" INTEGER NOT NULL DEFAULT 5,
    "notify_webhook_url" TEXT,
    "last_checked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_uptime_monitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_uptime_check" (
    "id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "up" BOOLEAN NOT NULL,
    "status" INTEGER,
    "response_ms" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_uptime_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_uptime_incident" (
    "id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "notified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "pulse_uptime_incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_experiment" (
    "id" UUID NOT NULL,
    "website_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "conversion_event" TEXT NOT NULL,
    "variants" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_experiment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "smtp_host" TEXT,
    "smtp_port" INTEGER NOT NULL DEFAULT 587,
    "smtp_secure" BOOLEAN NOT NULL DEFAULT false,
    "smtp_user" TEXT,
    "smtp_password" TEXT,
    "from_name" TEXT,
    "from_email" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_scheduler_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "alerts_interval_minutes" INTEGER NOT NULL DEFAULT 15,
    "reports_interval_minutes" INTEGER NOT NULL DEFAULT 60,
    "uptime_interval_minutes" INTEGER NOT NULL DEFAULT 5,
    "retention_interval_minutes" INTEGER NOT NULL DEFAULT 1440,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pulse_scheduler_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pulse_scheduler_state" (
    "job" TEXT NOT NULL,
    "last_run_at" TIMESTAMP(3),
    "next_due_at" TIMESTAMP(3),
    "last_result" TEXT,
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMP(3),

    CONSTRAINT "pulse_scheduler_state_pkey" PRIMARY KEY ("job")
);

-- CreateTable
CREATE TABLE "pulse_scheduler_log" (
    "id" UUID NOT NULL,
    "job" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "items" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pulse_scheduler_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pulse_custom_dashboard_user_id_idx" ON "pulse_custom_dashboard"("user_id");

-- CreateIndex
CREATE INDEX "pulse_alert_rule_website_id_enabled_idx" ON "pulse_alert_rule"("website_id", "enabled");

-- CreateIndex
CREATE INDEX "pulse_alert_log_website_id_created_at_idx" ON "pulse_alert_log"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_alert_log_rule_id_created_at_idx" ON "pulse_alert_log"("rule_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_report_schedule_website_id_enabled_idx" ON "pulse_report_schedule"("website_id", "enabled");

-- CreateIndex
CREATE INDEX "pulse_report_log_website_id_created_at_idx" ON "pulse_report_log"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_report_log_schedule_id_created_at_idx" ON "pulse_report_log"("schedule_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_webhook_delivery_website_id_created_at_idx" ON "pulse_webhook_delivery"("website_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pulse_uptime_monitor_website_id_key" ON "pulse_uptime_monitor"("website_id");

-- CreateIndex
CREATE INDEX "pulse_uptime_check_website_id_created_at_idx" ON "pulse_uptime_check"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_uptime_check_monitor_id_created_at_idx" ON "pulse_uptime_check"("monitor_id", "created_at");

-- CreateIndex
CREATE INDEX "pulse_uptime_incident_website_id_started_at_idx" ON "pulse_uptime_incident"("website_id", "started_at");

-- CreateIndex
CREATE INDEX "pulse_experiment_website_id_status_idx" ON "pulse_experiment"("website_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pulse_experiment_website_id_key_key" ON "pulse_experiment"("website_id", "key");

-- CreateIndex
CREATE INDEX "pulse_scheduler_log_job_created_at_idx" ON "pulse_scheduler_log"("job", "created_at");

-- AddForeignKey
ALTER TABLE "pulse_custom_dashboard" ADD CONSTRAINT "pulse_custom_dashboard_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_alert_rule" ADD CONSTRAINT "pulse_alert_rule_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_alert_log" ADD CONSTRAINT "pulse_alert_log_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "pulse_alert_rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_report_schedule" ADD CONSTRAINT "pulse_report_schedule_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_report_log" ADD CONSTRAINT "pulse_report_log_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "pulse_report_schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_webhook_config" ADD CONSTRAINT "pulse_webhook_config_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_uptime_monitor" ADD CONSTRAINT "pulse_uptime_monitor_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_uptime_check" ADD CONSTRAINT "pulse_uptime_check_monitor_id_fkey" FOREIGN KEY ("monitor_id") REFERENCES "pulse_uptime_monitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_uptime_incident" ADD CONSTRAINT "pulse_uptime_incident_monitor_id_fkey" FOREIGN KEY ("monitor_id") REFERENCES "pulse_uptime_monitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pulse_experiment" ADD CONSTRAINT "pulse_experiment_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
