ALTER TABLE "pulse_report_schedule" ADD COLUMN "send_weekday" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "pulse_report_schedule" ADD COLUMN "send_hour" INTEGER NOT NULL DEFAULT 9;
ALTER TABLE "pulse_report_schedule" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'UTC';
