FROM node:24-alpine AS frontend-build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY public ./public
COPY src ./src
ARG REACT_APP_API_BASE_URL=http://localhost:5000/api
ENV REACT_APP_API_BASE_URL=$REACT_APP_API_BASE_URL
RUN npm run build

FROM node:24-alpine
WORKDIR /app
COPY --from=frontend-build /app/build ./build
COPY --from=frontend-build /app/node_modules ./node_modules
USER node
EXPOSE 3000
CMD ["./node_modules/.bin/serve", "-s", "build", "-l", "3000"]
