FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
ENV HOME=/tmp NO_COLOR=1 CI=1
FROM base AS claude
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code@2.1.358 && claude --version
ENV CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
USER 65499:65499
FROM base AS codex
RUN npm install -g --no-audit --no-fund @openai/codex@0.180.0 && codex --version
USER 65499:65499
FROM base AS gemini
RUN npm install -g --no-audit --no-fund @google/gemini-cli@0.74.1 && gemini --version
USER 65499:65499
