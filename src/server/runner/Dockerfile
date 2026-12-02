FROM mcr.microsoft.com/playwright:v1.64.1-noble
WORKDIR /worker
RUN npm install --omit=dev --no-package-lock playwright-core@1.64.1
COPY worker.mjs /worker/worker.mjs
CMD ["node", "/worker/worker.mjs"]
