-- Recipient language for email, stored per user and per invite.
-- Null means unknown, and mail falls back to English.
ALTER TABLE "user" ADD COLUMN "language" TEXT;
ALTER TABLE "team_invite" ADD COLUMN "language" TEXT;
