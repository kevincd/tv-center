FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
COPY --chown=node:node backend/*.mjs ./
COPY --chown=node:node backend/migrations ./migrations
COPY --chown=node:node backend/scripts/migrate-pi.mjs ./scripts/migrate-pi.mjs
COPY --chown=node:node infra/scripts/backup.mjs ./backup.mjs
USER node
ENV NODE_ENV=production DB_PATH=/data/tv-center.sqlite PORT=8787
CMD ["node", "server.mjs"]
