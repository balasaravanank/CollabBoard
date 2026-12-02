# Static web app: build with Node, serve with nginx.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The signaling URL is baked into the bundle at build time.
ARG VITE_SIGNALING_URL=ws://localhost:4444
ARG VITE_ICE_SERVERS=
ENV VITE_SIGNALING_URL=$VITE_SIGNALING_URL
ENV VITE_ICE_SERVERS=$VITE_ICE_SERVERS
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
