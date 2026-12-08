# ── 1. Frontend (React + Vite) ──────────────────────────────────────────────
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ── 2. Backend (Rust + Axum) ────────────────────────────────────────────────
FROM rust:1-slim AS api
WORKDIR /api
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config && rm -rf /var/lib/apt/lists/*
COPY backend/ ./
RUN cargo build --release

# ── 3. Image akhir ──────────────────────────────────────────────────────────
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home rakit
WORKDIR /app
COPY --from=api /api/target/release/rakit-api /app/rakit-api
COPY --from=web /web/dist /app/static
ENV STATIC_DIR=/app/static PORT=8080
USER rakit
EXPOSE 8080
CMD ["/app/rakit-api"]
