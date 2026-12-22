FROM node:22-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/rules/package.json packages/rules/
COPY server/package.json server/
COPY client/package.json client/

FROM manifests AS client
RUN npm ci
COPY . .
RUN npm run build

FROM manifests AS server-deps
RUN npm ci --omit=dev -w server -w packages/rules

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=server-deps /app/node_modules node_modules
COPY package.json tsconfig.base.json ./
COPY packages/rules packages/rules
COPY server server
COPY --from=client /app/client/dist client/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
WORKDIR /app/server
# exec makes node process 1, so it receives SIGTERM itself.
CMD ["sh", "-c", "node --import tsx src/db/migrate.ts && exec node --import tsx src/index.ts"]
