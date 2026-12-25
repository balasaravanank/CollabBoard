# Every Node service, in one image. docker-compose.yml says which one a container runs.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps/app/package.json ./apps/app/
COPY services ./services
RUN npm ci --omit=dev --no-audit --no-fund \
  && mkdir /data && chown node:node /data
USER node
