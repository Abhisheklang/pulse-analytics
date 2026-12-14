#!/bin/sh
set -e
cd /app
node migrate/node_modules/prisma/build/index.js migrate deploy \
  --schema apps/web/prisma/schema.prisma
exec node apps/web/server.js
