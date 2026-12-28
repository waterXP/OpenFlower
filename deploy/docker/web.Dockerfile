FROM node:24.22.3-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS build
WORKDIR /workspace
RUN npm install --global pnpm@12.3.4 --ignore-scripts
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages packages
RUN pnpm install --filter @openflower/web... --frozen-lockfile
COPY apps/web apps/web
COPY apps/api/src/modules/modelDisplayConfig/km/displayNames.ts apps/api/src/modules/modelDisplayConfig/km/displayNames.ts
COPY scripts/lib/license-assets.mjs scripts/lib/license-assets.mjs
COPY LICENSE LICENSE.en NOTICE ./
ARG VITE_GLOB_API_URL=/api
RUN VITE_GLOB_API_URL="$VITE_GLOB_API_URL" VITE_APP_API_BASEURL="$VITE_GLOB_API_URL" pnpm --filter @openflower/web build

FROM nginxinc/nginx-unprivileged:1.30.4-alpine@sha256:442753882674b49ae2c1de83ed67896131c0777f56df5005e356e62bc3f7e7ce
COPY deploy/nginx/default.conf.template /etc/nginx/conf.d/default.conf
COPY --from=build --chown=101:101 /workspace/apps/web/chat-dist /usr/share/nginx/html
USER 101
EXPOSE 8080
