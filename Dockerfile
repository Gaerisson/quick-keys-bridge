FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ pkg-config libudev-dev libusb-1.0-0-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libudev1 libusb-1.0-0 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY *.mjs ./
COPY web ./web
ENV HOST=0.0.0.0 DATA_DIR=/data
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD ["node", "-e", "require('node:net').connect(8080,'127.0.0.1').on('connect',function(){this.end()}).on('error',()=>process.exit(1))"]
CMD ["node", "start.mjs"]
