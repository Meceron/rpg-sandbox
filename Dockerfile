# Production image: builds the client, runs the server (which also serves the static client).
# The server and the rule modules are TypeScript run by tsx at start (a runtime dependency of the server), so a module can
# ship its engine.ts without a build step. The process runs as the unprivileged "node" user.
# The base image; the CI takes it from a Docker Hub mirror (--build-arg NODE_IMAGE=...), Docker Hub refused its runners.
ARG NODE_IMAGE=node:22-slim
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY shared shared
COPY server server
COPY client client
COPY modules modules
RUN npm run build

FROM ${NODE_IMAGE}
WORKDIR /app
# HEXA_PROFILE=framework: the bare framework (no WoW descriptors); the admin installs the game system from zip packs. "full" loads every module of the repo.
ENV NODE_ENV=production PORT=3001 DATA_DIR=/data HEXA_PROFILE=framework
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
# only what runs: no vite, no test tools, no type definitions
RUN npm ci --omit=dev --workspace=@rpg/server --workspace=@rpg/shared --include-workspace-root=false && npm cache clean --force
COPY shared shared
COPY server server
COPY modules modules
COPY --from=build /app/client/dist client/dist
# which build this is (the footer of the pages shows it): the CI passes the commit and the time; an image built by hand has none. Last, so a new
# commit changes only the layers after it.
ARG GIT_SHA=
ARG BUILD_TIME=
ARG GIT_REPO=
ENV HEXA_BUILD_SHA=$GIT_SHA HEXA_BUILD_TIME=$BUILD_TIME HEXA_BUILD_REPO=$GIT_REPO
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "run", "start"]
