# Company Brain web app (Next.js). Build context: the repository root.
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/design-system/package.json packages/design-system/
COPY packages/api-client/package.json packages/api-client/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages/design-system packages/design-system
COPY packages/api-client packages/api-client
ARG NEXT_PUBLIC_CHAT_URL=ws://localhost:4000/socket/member
ARG NEXT_PUBLIC_BASE_DOMAIN=localhost
ENV NEXT_PUBLIC_CHAT_URL=$NEXT_PUBLIC_CHAT_URL NEXT_PUBLIC_BASE_DOMAIN=$NEXT_PUBLIC_BASE_DOMAIN NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @company-brain/web build

FROM node:22-alpine
RUN adduser -D -u 10001 web
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=web:web /repo/apps/web/.next/standalone ./
COPY --from=build --chown=web:web /repo/apps/web/.next/static ./apps/web/.next/static
USER web
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
