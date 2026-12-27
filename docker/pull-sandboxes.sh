#!/usr/bin/env sh
set -eu

echo "==> Pulling AegisRun sandbox base images..."
docker pull python:3.11-alpine
docker pull gcc:13-bookworm
docker pull eclipse-temurin:17-alpine

echo "==> Building pre-warmed Go 1.22 sandbox image..."
docker build -t aegisrun-go:1.22-alpine -f docker/go-sandbox.Dockerfile docker

echo "==> Sandbox images ready!"
docker images --format "table {{.Repository}}\t{{.Tag}}\t{{.Size}}" | grep -E "REPOSITORY|python|gcc|eclipse-temurin|aegisrun-go" || true

