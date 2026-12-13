# The LinkTwin MCP server (stdio) in a container, for Docker and the Docker MCP Catalog.
#
#   docker build -t linktwin-mcp .
#   docker run -i --rm -e LINKTWIN_API_KEY=your_api_key_here linktwin-mcp
#
# It builds the three workspace packages from this repository and runs packages/mcp.
# Without LINKTWIN_API_KEY it still starts and lists its tools; each call then says
# how to set the key.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json tsconfig.base.json ./
COPY packages ./packages
RUN npm ci --no-audit --no-fund \
 && npm run build \
 && npm prune --omit=dev --no-audit --no-fund

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
USER node
ENTRYPOINT ["node", "packages/mcp/dist/bin.js"]
