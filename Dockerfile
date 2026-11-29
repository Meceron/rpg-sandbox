# Production image: builds the client, runs the server (which also serves the static client).
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY shared shared
COPY modules modules
COPY server server
COPY client client
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3001 DATA_DIR=/data
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/package.json /app/tsconfig.base.json ./
COPY --from=build /app/shared shared
COPY --from=build /app/modules modules
COPY --from=build /app/server server
COPY --from=build /app/client/dist client/dist
VOLUME /data
EXPOSE 3001
CMD ["npm", "run", "start"]
