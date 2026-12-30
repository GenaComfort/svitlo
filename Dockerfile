FROM node:20-slim
# pdftotext: PDF-розрахунок в адмінці; tesseract + imagemagick: графік із картинок
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-eng imagemagick && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY . .
ENV NODE_ENV=production
CMD ["node", "server.js"]
