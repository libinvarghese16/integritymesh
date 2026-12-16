# Build the web app, then serve it from the API container
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY engine/ engine/
COPY backend/ backend/
RUN pip install --no-cache-dir ./engine fastapi "sqlmodel>=0.0.22" "uvicorn[standard]" "psycopg[binary]"
COPY --from=web /web/dist frontend/dist
WORKDIR /app/backend
ENV FRONTEND_DIST=/app/frontend/dist DATABASE_URL=sqlite:////data/rbi.db
VOLUME /data
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
