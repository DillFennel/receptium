FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY mocks/model ./mocks/model
COPY data/ingredient-catalog.json ./data/ingredient-catalog.json
COPY contracts ./contracts
ENV MODEL_MOCK_HOST=0.0.0.0 MODEL_MOCK_PORT=8000
USER node
EXPOSE 8000
CMD ["node", "mocks/model/server.ts"]

