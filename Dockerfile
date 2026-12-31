# Container for the VPS (Hostinger + Coolify, Dec 2026). Vercel ignores this file.
# Coolify builds it on every push to the branch it watches and runs it behind its proxy (HTTPS).
FROM node:24-alpine
WORKDIR /app
# TZ=UTC: `date` columns become a Date at the server's midnight, so the server must run in UTC as Vercel does
# (see db.js). Business dates use BUSINESS_TZ (Asia/Karachi) in the code, not the server clock.
ENV NODE_ENV=production TZ=UTC PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
RUN npm run build:ui
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/config.js || exit 1
CMD ["node", "server.js"]
