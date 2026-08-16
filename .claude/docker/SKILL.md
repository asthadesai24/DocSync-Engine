---
name: docker
description: Containerize and run full-stack applications safely and reproducibly
version: 1.0.0
category: infrastructure
dependencies: []
---

## Purpose

Use Docker to create reproducible development and production environments for React, Node/Express, MongoDB, and MySQL.

## Core concepts

Images are immutable build artifacts; containers are runtime instances. Dockerfiles define layers; Compose defines multi-service networks, volumes, environment wiring, health checks, and dependencies. Named volumes retain database data; bind mounts suit local source development.

## Project structure

Keep service Dockerfiles at service roots or in `docker/`, a root `docker-compose.yml`, `.dockerignore` beside each build context, `.env.example` for variable names, and production overrides separate from development compose files.

## Conventions

Pin base-image major/minor versions or digests, use small official images, non-root users, explicit working directories, `.dockerignore`, build args only for non-secrets, runtime environment variables for config, and health checks for stateful dependencies.

## Patterns

For React, use a multi-stage build (`node` build stage then a minimal static web server); for Node/Express, copy lockfile first, use `npm ci --omit=dev` in production, expose only its application port, and run as non-root. Compose connects `frontend -> api -> mongo` or `frontend -> api -> mysql` on private networks; publish only frontend/API ports required by users. Mongo/MySQL use named volumes and credentials from secrets/environment, never baked into images.

## Mistakes to avoid

Avoid `latest`, copying `.env`/`node_modules`/source secrets into images, root database passwords in Git, source bind mounts in production, `depends_on` as readiness, privileged containers, and publishing database ports by default.

## Debugging

Use `docker compose config`, `docker compose ps`, `logs`, `exec`, and image history. Confirm ports, network DNS service names, mounted paths, effective environment names (not secret values), and health status before changing app code.

## Testing

Build each image from a clean context, run Compose smoke tests, assert health endpoints, test migrations against disposable volumes, and scan images/dependencies in CI where available. Test that production images start without source mounts.

## Security

Use non-root users, read-only filesystems where compatible, drop unnecessary capabilities, minimal images, network segmentation, secret managers for production, patched images, and never `COPY . .` without a sound `.dockerignore`.

## Performance

Order Dockerfile layers to cache dependency installation, keep contexts/images small, use multi-stage builds, tune service resource limits appropriately, and use named volumes for database I/O. Do not optimize by removing required health/observability.

## Integration

Containerize React static output, Node/Express API, and either MongoDB or MySQL. Read `skills/fullstack/SKILL.md` for service boundaries, environment contracts, startup order, and full-stack generation.

## Good implementation

A Compose project has an API health endpoint, API waits/retries for its database, database has a named volume and health check, frontend calls API via configured public URL, and all credentials come from uncommitted environment/secrets.

## Anti-patterns

Avoid one container containing frontend, API, and database, mutating containers manually, Dockerfile secrets, bloated build contexts, `sleep 10` startup synchronization, and unbounded `restart: always` masking failures.

## Load this skill

Load for Dockerfiles, Compose, images, containers, development environments, deployment/runtime hardening, or full-stack container debugging.
