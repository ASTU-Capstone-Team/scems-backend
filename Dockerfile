# Multi-stage production Dockerfile for scems-backend (Node.js 22 + Prisma 6)
# Optional Chromium installation for live ASTU portal Puppeteer verification:
#   docker build --build-arg INSTALL_CHROMIUM=true -t scems-backend .

FROM node:22-bookworm-slim AS deps
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
# Install system Chromium by default so live ASTU portal verification works out of the box
# on container hosts (e.g. Render). Pass --build-arg INSTALL_CHROMIUM=false for a smaller image.
ARG INSTALL_CHROMIUM=true
ENV NODE_ENV=production
ENV PORT=5000
ENV PUPPETEER_SKIP_DOWNLOAD=true

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && if [ "$INSTALL_CHROMIUM" = "true" ]; then \
       apt-get install -y --no-install-recommends chromium; \
     fi \
  && rm -rf /var/lib/apt/lists/*

ENV CHROME_EXECUTABLE_PATH=""

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY docs ./docs

RUN mkdir -p /app/storage && chown -R node:node /app
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
