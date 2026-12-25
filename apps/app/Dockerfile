FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY services ./services
COPY apps/app ./apps/app
RUN npm ci --no-audit --no-fund && npm run build -w @collabboard/app

FROM nginx:1.28-alpine
COPY apps/app/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/app/docker/entrypoint.sh /usr/local/bin/entrypoint.sh
# sed: a checkout made on Windows may carry CRLF, which breaks the shebang.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh && chmod +x /usr/local/bin/entrypoint.sh
COPY --from=build /app/apps/app/dist /usr/share/nginx/html
EXPOSE 80

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
