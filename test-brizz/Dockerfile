FROM node:22-alpine

RUN apk add --no-cache su-exec

WORKDIR /app

COPY package.json server.mjs core.mjs index.html sw.js manifest.json icon.svg SURUM_MANIFESTI.json ./

RUN mkdir -p /app/data && chown -R node:node /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV BRIZZKIDS_DATA_DIR=/app/data

EXPOSE 8787

VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/bin/sh", "-c", "mkdir -p /app/data/backups && if [ \"$(id -u)\" = '0' ]; then chown -R node:node /app/data && chmod 700 /app/data /app/data/backups && exec su-exec node \"$@\"; else exec \"$@\"; fi", "--"]
CMD ["node", "--no-warnings", "server.mjs"]
