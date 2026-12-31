FROM node:24-alpine

WORKDIR /app

ARG APP_VERSION=0.1.0

COPY package*.json ./

RUN npm ci --omit=dev

COPY . .

EXPOSE 3000

ENV APP_VERSION=$APP_VERSION

USER node

CMD [ "npm", "start" ]
