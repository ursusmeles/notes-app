FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY --from=build /app/node_modules/ws ./node_modules/ws
COPY --from=build /app/node_modules/yjs ./node_modules/yjs
COPY --from=build /app/node_modules/lib0 ./node_modules/lib0
COPY --from=build /app/node_modules/isomorphic.js ./node_modules/isomorphic.js
RUN install -d -o node -g node -m 700 /data
USER node
ENV NOTES_DATA=/data NOTES_BIND=0.0.0.0 NODE_ENV=production
EXPOSE 8787
CMD ["node", "server/notes.mjs"]
