FROM node:22-alpine AS build
WORKDIR /service
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:22-alpine
WORKDIR /service
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
COPY --from=build /service/node_modules ./node_modules
COPY --from=build /service/dist ./dist
USER node
EXPOSE 3001
CMD ["node", "dist/index.mjs"]
