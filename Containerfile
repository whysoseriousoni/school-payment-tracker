# Production image: builds the React UI, then FastAPI serves it over HTTPS.
# Built and run on Windows by deploy/deploy.ps1. All data lives in the /data volume.
FROM docker.io/library/node:22-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ .
RUN npm run build

FROM docker.io/library/python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TZ=Asia/Kolkata \
    SPT_DEPLOY=container SPT_DATA_DIR=/data/store SPT_SECRETS_DIR=/data/secrets SPT_LOG_DIR=/data/logs
WORKDIR /app/backend
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ .
COPY --from=ui /ui/dist /app/frontend/dist
VOLUME /data
EXPOSE 8443
CMD ["python", "run.py"]
