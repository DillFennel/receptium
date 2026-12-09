FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
FROM node:24-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/data ./data
COPY --from=build --chown=node:node /app/contracts ./contracts
COPY --from=build --chown=node:node /app/database ./database
COPY --from=build --chown=node:node /app/scripts/backup.ts ./scripts/backup.ts
COPY --from=build --chown=node:node /app/src/lib/files.ts ./src/lib/files.ts
RUN mkdir -p /app/.local && chown node:node /app/.local
USER node
EXPOSE 3000
CMD ["node", "server.js"]

