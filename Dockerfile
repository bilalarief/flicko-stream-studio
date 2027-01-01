FROM node:24-bookworm-slim AS build
WORKDIR /studio
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium chromium-sandbox fonts-liberation ca-certificates && rm -rf /var/lib/apt/lists/*
ENV BROWSER_EXECUTABLE=/usr/bin/chromium
WORKDIR /studio
COPY --from=build /studio/package*.json ./
COPY --from=build /studio/node_modules ./node_modules
COPY --from=build /studio/server ./server
COPY --from=build /studio/src ./src
COPY --from=build /studio/dist ./dist
RUN mkdir /studio/storage && chown node:node /studio/storage
ENV NODE_ENV=production DATA_DIR=/studio/storage
USER node
EXPOSE 5173
CMD ["node","--import","tsx","server/index.ts"]
