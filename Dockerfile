FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY scripts/build-web.mjs ./scripts/
COPY assets ./assets
COPY src ./src
RUN npm run build

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS apprise
RUN apk upgrade --no-cache \
  && apk add --no-cache python3 py3-pip
COPY requirements.txt /tmp/
RUN python3 -m venv --without-pip /opt/apprise \
  && pip --python /opt/apprise/bin/python3 install --no-cache-dir --only-binary=:all: --require-hashes -r /tmp/requirements.txt

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
RUN apk upgrade --no-cache \
  && apk add --no-cache libstdc++ python3 su-exec \
  && mkdir -p /data \
  && chown 99:100 /data
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=apprise /opt/apprise /opt/apprise
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/PilaScat/stocknock" \
  org.opencontainers.image.description="Watches several orders for the UniFi store at once and tells you when everything in an order can be bought together. Not affiliated with Ubiquiti Inc." \
  org.opencontainers.image.licenses="MIT" \
  org.opencontainers.image.version="$VERSION"
ENV NODE_ENV=production \
  DATA_DIR=/data \
  PORT=8791 \
  APPRISE_PYTHON=/opt/apprise/bin/python3 \
  PYTHONDONTWRITEBYTECODE=1 \
  APP_VERSION=$VERSION
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY bridge ./bridge
COPY package.json LICENSE NOTICE ./
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
EXPOSE 8791
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8791) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
