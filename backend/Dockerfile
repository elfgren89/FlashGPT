FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV FLASHGPT_HOST=0.0.0.0
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY *.js ./
USER node
EXPOSE 5000
CMD ["node", "server.js"]
