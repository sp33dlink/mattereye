# MatterEye: viewer + companion server, optionally with the Open Home Foundation Matter server.
# Needs host networking (Matter uses mDNS and IPv6 link-local addresses), so it runs on Linux hosts.
#   docker compose up -d          (see compose.yaml)
FROM node:24-slim

WORKDIR /app
# The Matter server is the only npm package, and only needed for --matter.
ARG MATTER_SERVER_VERSION=1.6.1
RUN npm install --omit=dev --no-audit --no-fund "matter-server@${MATTER_SERVER_VERSION}" \
 && npm cache clean --force

COPY matter-viewer.html matter-viewer-server.mjs ./
COPY demo/ ./demo/

# Everything that must survive an update lives in /data:
#   /data/matter               controller identity (fabric keys) of the Matter server
#   /data/viewer-data.sqlite   settings, history, offline log, battery data
ENV MATTER_STORAGE=/data/matter \
    VIEWER_DB=/data/viewer-data.sqlite
VOLUME /data
EXPOSE 5581

ENTRYPOINT ["node", "matter-viewer-server.mjs"]
CMD ["--matter", "--lan"]
