FROM python:3.12-slim

WORKDIR /app
COPY api/requirements.txt api/requirements.txt
RUN pip install --no-cache-dir -r api/requirements.txt

COPY api/ api/
COPY dashboard/data/forecasts.json dashboard/data/forecasts.json

RUN useradd --create-home appuser
USER appuser

# Render sets PORT; 8000 is the local default
ENV PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn api.main:app --host 0.0.0.0 --port ${PORT}"]
