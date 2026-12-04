# Production image: docker build -t majlis . && docker run --env-file .env.production -p 3107:3107 majlis
# NEXT_PUBLIC_* values are baked in at build time (pass with --build-arg).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_SITE_NAME
ARG NEXT_PUBLIC_GA_ID
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
ENV NODE_ENV=production PORT=3107 STORAGE_DIR=/data/storage
RUN mkdir -p /data/storage && chown -R node:node /data /app
USER node
EXPOSE 3107
VOLUME ["/data/storage"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply migrations, then start. Seed once manually: docker compose exec app npm run db:seed
CMD ["sh", "-c", "npx prisma migrate deploy && npx next start -p ${PORT}"]
