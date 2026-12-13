FROM node:22-bookworm-slim AS frontend

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY assets ./assets
COPY static ./static
COPY tailwind.config.js vite.config.mts tsconfig.json ./
RUN npm run build

FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.5 /uv /uvx /bin/

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH" \
    DJANGO_SETTINGS_MODULE=project.settings_production \
    DJANGO_VITE_DEV_MODE=False

WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY . .
COPY --from=frontend /app/static ./static
RUN DJANGO_SETTINGS_MODULE=project.settings DATABASE_URL=sqlite:///:memory: uv run manage.py collectstatic --noinput

EXPOSE 8000
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn project.wsgi:application --bind 0.0.0.0:8000 --workers 2 --timeout 120"]
