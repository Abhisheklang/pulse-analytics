#!/bin/sh
set -e
cd /app
node migrate/node_modules/prisma/build/index.js migrate deploy \
  --schema apps/web/prisma/schema.prisma
# Opt-in first-run seed: PULSE_SEED=1 loads the demo dataset and the
# first accounts, printing generated credentials once to the container
# log. It is a no-op once any account exists, so leaving it set across
# restarts is safe. Manual refresh inside a running container:
#   docker compose exec app node apps/web/prisma/seed.js
if [ "$PULSE_SEED" = "1" ]; then
  PULSE_SEED_IF_EMPTY=1 node apps/web/prisma/seed.js
fi
exec node apps/web/server.js
