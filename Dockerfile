# Nothing in here depends on the kind of processor. So both kinds of image are made on the one that builds, which is much faster.
FROM --platform=$BUILDPLATFORM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY tsconfig.base.json ./
COPY shared shared
COPY web web
RUN npm run build

# Only the packages that the server needs.
FROM --platform=$BUILDPLATFORM node:24-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --ignore-scripts -w server && mkdir /data

FROM node:24-slim AS topaz
# deploy/update.sh finds old versions by it, to remove them.
LABEL org.opencontainers.image.title=Topaz
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=18000 TOPAZ_DATA=/data
COPY --from=packages --chown=node:node /data /data
COPY --from=packages /app ./
COPY shared shared
COPY server/src server/src
COPY --from=build /app/web/dist web/dist
USER node
VOLUME /data
EXPOSE 18000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 18000) + '/api/session').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/main.ts"]

# Only made if compose.override.yaml asks for it: with Claude Code, see docs/install.md.
FROM topaz AS with-claude-code
USER root
RUN npm install -g @anthropic-ai/claude-code && npm cache clean --force
USER node

# What is made otherwise.
FROM topaz
