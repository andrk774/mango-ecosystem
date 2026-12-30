FROM node:26.15.1-alpine AS live
WORKDIR /app/tools/live
COPY tools/live/package*.json ./
RUN npm ci --legacy-peer-deps --ignore-scripts --no-audit
COPY tools/live ./
RUN mkdir -p /app/src && node build.cjs

FROM node:26.15.1-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src ./src
COPY public ./public
COPY --from=live /app/src/live-hub.cjs ./src/live-hub.cjs
COPY --from=live /app/public/live ./public/live
RUN mkdir -p /app/apk-store && chown node:node /app/apk-store
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/server.js"]
