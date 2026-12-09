FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY services ./services
COPY apps/admin ./apps/admin
COPY apps/web ./apps/web
RUN npm run build && npm prune --omit=dev

USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && npm run start:api"]
