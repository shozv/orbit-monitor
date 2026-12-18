FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html main.tsx style.css vite-env.d.ts ./
COPY public ./public
RUN npm run build

FROM python:3.12-slim-bookworm
WORKDIR /app
ENV STATE_DIRECTORY=/state PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UNITS=""
RUN mkdir /state && chown 10001:10001 /state
COPY --from=build /src/dist ./dist
COPY *.py ./
USER 10001:10001
CMD ["python","monitor.py"]
