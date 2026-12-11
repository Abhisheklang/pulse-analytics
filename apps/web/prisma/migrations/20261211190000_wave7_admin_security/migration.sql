CREATE TABLE "two_factor_auth" (
    "user_id" UUID NOT NULL,
    "secret_encrypted" TEXT,
    "pending_secret_encrypted" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "two_factor_auth_pkey" PRIMARY KEY ("user_id")
);
CREATE TABLE "two_factor_backup_code" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "two_factor_backup_code_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "two_factor_otp_used" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "counter" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "two_factor_otp_used_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "two_factor_rate_limit" (
    "user_id" UUID NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "two_factor_rate_limit_pkey" PRIMARY KEY ("user_id")
);
CREATE INDEX "two_factor_backup_code_user_id_used_at_idx" ON "two_factor_backup_code"("user_id", "used_at");
CREATE UNIQUE INDEX "two_factor_otp_used_user_id_counter_key" ON "two_factor_otp_used"("user_id", "counter");
ALTER TABLE "two_factor_auth" ADD CONSTRAINT "two_factor_auth_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "two_factor_backup_code" ADD CONSTRAINT "two_factor_backup_code_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "two_factor_otp_used" ADD CONSTRAINT "two_factor_otp_used_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "two_factor_rate_limit" ADD CONSTRAINT "two_factor_rate_limit_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
