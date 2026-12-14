FROM node:20-slim
# pdftotext потрібен, щоб читати PDF-розрахунок в адмінці
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY . .
ENV NODE_ENV=production
CMD ["node", "server.js"]
