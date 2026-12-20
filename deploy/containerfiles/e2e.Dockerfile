# syntax=docker/dockerfile:1
# Slim Playwright runner for E2E CI: Node 24 + Chromium headless shell + OS deps.
# Built once per Playwright version and published to GHCR.
FROM docker.io/library/node:24-bookworm-slim

ARG PLAYWRIGHT_VERSION
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN useradd -m -u 1001 pwuser && \
    npx --yes playwright@${PLAYWRIGHT_VERSION} install --with-deps --only-shell chromium && \
    rm -rf /var/lib/apt/lists/* /root/.npm /tmp/* && \
    chmod -R 777 /ms-playwright
