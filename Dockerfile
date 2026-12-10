FROM --platform=$BUILDPLATFORM node:24-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/public ./public
COPY frontend/src ./src
ARG PUBLIC_URL=
ARG REACT_APP_API_BASE_URL=
ENV PUBLIC_URL=$PUBLIC_URL
ENV REACT_APP_API_BASE_URL=$REACT_APP_API_BASE_URL
RUN npm run build

FROM node:24-alpine
WORKDIR /app/backend
ENV NODE_ENV=production
ENV PORT=5000
ENV FLASHGPT_HOST=0.0.0.0
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/*.js ./
COPY --from=frontend-build /app/frontend/build /app/frontend/build
USER node
EXPOSE 5000
CMD ["node", "server.js"]
