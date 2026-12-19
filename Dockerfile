FROM node:22-bookworm-slim

LABEL io.modelcontextprotocol.server.name="io.github.jerry1022/botswitchboard"

WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3737
ENV CONFIG_PATH=/data/botswitchboard.config.json

COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
COPY bin ./bin
COPY docker/entrypoint.sh /entrypoint.sh
RUN npm run build \
  && npm prune --omit=dev \
  && chmod +x /entrypoint.sh bin/botswitchboard.js \
  && mkdir -p /data

# The process stays root so a fresh named volume at /data is writable.
# Publish the port only on a trusted interface.
EXPOSE 3737
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3737)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/entrypoint.sh"]
