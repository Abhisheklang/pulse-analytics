#!/bin/sh
set -e
cd /app/apps/web
../../node_modules/.bin/prisma migrate deploy
exec node scripts/run.mjs start
