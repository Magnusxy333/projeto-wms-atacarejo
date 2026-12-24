FROM node:24-bookworm-slim
WORKDIR /e2e
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
CMD ["sh", "-c", "npm run typecheck && npm test"]
