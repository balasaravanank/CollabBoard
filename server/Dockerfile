# Signaling relay. Tiny, stateless, one port.
FROM node:22-alpine
WORKDIR /srv
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY signaling.mjs ./
ENV PORT=4444
EXPOSE 4444
USER node
CMD ["node", "signaling.mjs"]
