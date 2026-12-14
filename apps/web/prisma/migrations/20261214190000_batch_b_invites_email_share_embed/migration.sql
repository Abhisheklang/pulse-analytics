-- Batch B: team/guest email invitations, sent-email log and suppression,
-- share-link password and embed flag. Hand-written to match schema.prisma.
ALTER TABLE "share" ADD COLUMN "password_hash" TEXT;
ALTER TABLE "share" ADD COLUMN "embeddable" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "team_invite" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'team-member',
    "team_id" UUID,
    "website_id" UUID,
    "invited_by_id" UUID,
    "accepted_by_id" UUID,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "team_invite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "team_invite_token_hash_key" ON "team_invite"("token_hash");
CREATE INDEX "team_invite_team_id_accepted_at_idx" ON "team_invite"("team_id", "accepted_at");
CREATE INDEX "team_invite_website_id_accepted_at_idx" ON "team_invite"("website_id", "accepted_at");
CREATE INDEX "team_invite_email_idx" ON "team_invite"("email");
ALTER TABLE "team_invite" ADD CONSTRAINT "team_invite_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "team_invite" ADD CONSTRAINT "team_invite_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "team_invite" ADD CONSTRAINT "team_invite_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "team_invite" ADD CONSTRAINT "team_invite_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "website_guest" (
    "website_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "website_guest_pkey" PRIMARY KEY ("website_id", "user_id")
);
CREATE INDEX "website_guest_user_id_idx" ON "website_guest"("user_id");
ALTER TABLE "website_guest" ADD CONSTRAINT "website_guest_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "website_guest" ADD CONSTRAINT "website_guest_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "email_log" (
    "id" UUID NOT NULL,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'general',
    "status" TEXT NOT NULL,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "email_log_to_created_at_idx" ON "email_log"("to", "created_at");
CREATE INDEX "email_log_status_created_at_idx" ON "email_log"("status", "created_at");

CREATE TABLE "email_suppression" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_suppression_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_suppression_email_key" ON "email_suppression"("email");
