FROM node:22-alpine
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY frontend/ /app/frontend/
COPY frontend/templates/ /app/templates-seed/
COPY automation/ /app/automation/
ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "src/server.js"]
