FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev

COPY . .

FROM alpine:latest AS runner
WORKDIR /app
RUN apk upgrade --no-cache && apk add --no-cache libstdc++ ca-certificates
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder /app /app
ARG APP_VERSION=0.1.0
EXPOSE 3000

ENV APP_VERSION=$APP_VERSION

USER 10001:10001

CMD ["node", "node_modules/fastify-cli/cli.js", "start", "-l", "info", "app.js"]
