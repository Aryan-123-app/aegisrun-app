# QODEX

> **Where Logic earns its worth.**

A fault-tolerant **Remote Code Execution (RCE)** and automated judging engine built with **Go**, **Docker Engine SDK**, **Redis 7**, **Gin**, and **Gorilla WebSockets**.

Users submit **Python, C++, Java, or Go** code, receive real-time pipeline status updates over WebSockets, and get automated test-case verdicts plus runtime/memory telemetry — all executed inside isolated, ephemeral Docker containers.

---

## Architecture

```text
Client / IDE (Phase 3)
   │  POST /api/submit  ──► 202 Accepted { job_id, ws_url }
   │  WS   /ws?job_id=… ◄── live StatusEvent stream
   ▼
cmd/api (Gin + Gorilla WebSockets)
   │  LPush job + SET state snapshot + PUBLISH event
   ▼
Redis 7 (List Queue + Pub/Sub + TTL State Snapshots)
   ▲  BRPop job / PUBLISH "Container Attached" -> "Running" -> "Completed"
   │
cmd/worker (bounded goroutine pool)
   │  Docker Engine Go SDK
   ▼
Ephemeral Sandbox Containers (python / cpp / java / go)
```

### Project Layout

```text
aegisrun/
├── cmd/
│   ├── api/main.go             # Gin REST API + WebSocket Hub
│   ├── worker/main.go          # Concurrent Redis worker pool
│   └── sandbox-test/main.go    # Live Docker security & runtime test suite
├── docker/
│   └── go-sandbox.Dockerfile   # Pre-warmed Go 1.22 stdlib cache image
├── internal/
│   ├── api/                    # HTTP handlers, CORS router, WebSocket streaming
│   ├── config/                 # Environment configuration loader
│   ├── judge/                  # Multi-test grader, output normalization, verdicts
│   ├── models/                 # Shared domain structs & StatusEvent types
│   ├── problems/               # Starter problem catalog (in-memory for Phase 2)
│   ├── queue/                  # Redis List queue + Pub/Sub + job state snapshots
│   └── sandbox/                # Docker SDK container lifecycle & language specs
├── docker-compose.yml          # Redis 7 service with healthcheck & AOF persistence
└── go.mod
```

---

## Security & Sandbox Controls

Every container launched by `internal/sandbox/runner.go` enforces:

1. **Zero network access:** `NetworkDisabled: true`
2. **Hard Linux cgroup quotas:**
   - Memory: `128 MB` (`Memory` = `MemorySwap`, swap disabled so OOM kills immediately)
   - CPU: `0.5 vCPU` (`NanoCPUs: 500_000_000`)
   - PIDs: `50` (`PidsLimit` neutralizes fork bombs)
3. **Hardening:** `no-new-privileges:true`, `Tty: false`, 64 KB source/stdin payload caps, 1 MB stdout/stderr capture cap
4. **Safe payload injection:** Source code and `stdin` are Base64-encoded before writing via `printf '%s' '<b64>' | base64 -d` (no shell injection, no host bind-mounts)
5. **Hard timeouts:** `context.WithTimeout` — `5s` compilation timeout (C++/Java/Go), `3s` execution timeout per test case
6. **Zero leaked containers:** Guaranteed `defer` calling `ContainerRemove` with `Force: true` and `RemoveVolumes: true` on a fresh `context.Background()`
7. **Clean log demultiplexing:** `stdcopy.StdCopy` separates `stdout` and `stderr`

---

## Supported Languages & Base Images

| Language | Image | Notes |
| --- | --- | --- |
| Python | `python:3.11-alpine` | Interpreted (`python3 -u`) |
| C++ | `gcc:13-bookworm` | `g++ -O2 -std=c++17` (`gcc:13-alpine` does not exist on Docker Hub) |
| Java | `eclipse-temurin:17-alpine` | JVM heap/metaspace tuned to fit inside the `128 MB` cgroup ceiling |
| Go | `aegisrun-go:1.22-alpine` | Built from `docker/go-sandbox.Dockerfile` with pre-warmed `CGO_ENABLED=0` stdlib cache |

> **Why a custom Go image?** Stock `golang:1.22-alpine` ships without a pre-warmed `GOCACHE`, so compiling `fmt` from scratch on `0.5 vCPU / 128 MB` takes `7–25s` and gets OOM-killed. Pre-warming `go build std` cuts Go compile time to `~980ms` at `~11 MB` RAM.

---

## Getting Started

### 1. Prepare Sandbox Images

```powershell
docker pull python:3.11-alpine
docker pull gcc:13-bookworm
docker pull eclipse-temurin:17-alpine
docker build -t aegisrun-go:1.22-alpine -f docker/go-sandbox.Dockerfile docker
```

### 2. Verify Sandbox Engine (Phase 1)

```powershell
# Unit tests (no Docker daemon required)
go vet ./...
go test -v ./...

# Live Docker verification suite (10 checks: I/O, shell injection, TLE,
# network isolation, fork bomb, OOMKill, C++/Java/Go grading)
go run ./cmd/sandbox-test
```

> **Windows Docker Desktop note:** If the Go Docker SDK cannot auto-detect the `desktop-linux` context pipe, set:
> ```powershell
> $env:DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine"
> ```

### 3. Start Redis & Run the API + Worker (Phase 2)

```powershell
# Start Redis 7
docker compose up -d --wait

# Terminal 1 — API server (http://localhost:8080)
go run ./cmd/api

# Terminal 2 — Background worker pool
go run ./cmd/worker

# Terminal 3 — Frontend IDE (http://localhost:5173)
npm --prefix frontend install
npm --prefix frontend run dev
```

---

## API Reference

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Redis connectivity check & current queue depth |
| `GET /api/problems` | List available problems (hidden test cases stripped) |
| `GET /api/problems/:id` | Problem detail, examples, and starter code per language |
| `POST /api/submit` | Validate & enqueue job, returns `202 Accepted` with `job_id` and `ws_url` |
| `GET /api/submissions/:job_id` | Fetch latest persisted `StatusEvent` snapshot (polling fallback) |
| `GET /ws?job_id=<id>` | WebSocket stream for real-time lifecycle events (`Queued` → `Container Attached` → `Running` → `Completed`) |

### `POST /api/submit` Example

```json
{
  "problem_id": "two-sum",
  "mode": "submit",
  "language": "go",
  "source_code": "package main\n..."
}
```

Modes:
- `submit` — Grades against all test cases (including hidden) and stops on first failure.
- `run` — Runs only visible sample test cases.
- `custom` — Executes `source_code` directly against `custom_input` without expected-output grading.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `API_PORT` | `:8080` | HTTP/WebSocket listen address |
| `REDIS_ADDR` | `localhost:6379` | Redis server address |
| `REDIS_PASSWORD` | `""` | Redis auth password |
| `REDIS_DB` | `0` | Redis database index |
| `WORKER_COUNT` | `4` | Concurrent worker goroutines in `cmd/worker` |
| `EXEC_TIMEOUT` | `3s` | Execution timeout per test case |
| `COMPILE_TIMEOUT` | `5s` | Compilation timeout for C++, Java, Go |
| `MEMORY_LIMIT_BYTES` | `134217728` | Hard RAM & swap ceiling (128 MB) |
| `NANO_CPUS` | `500000000` | CPU quota (0.5 vCPU) |
| `PIDS_LIMIT` | `50` | Max container PIDs |
| `ALLOWED_ORIGINS` | `*` | Comma-separated CORS / WebSocket origins |
| `RESULT_TTL` | `1h` | Redis TTL for persisted job snapshots |

---

## Free 24/7 Cloud Deploy (Render + Vercel, Zero SSH, Zero Judge0)

AegisRun supports a **Redis-free, Docker-socket-free cloud mode** (`QUEUE_DRIVER=memory`, `SANDBOX_DRIVER=vercel`, `EMBEDDED_WORKER=true`) running user code inside **Vercel Sandbox Firecracker microVMs** (free Hobby quota), while preserving the full Redis + Docker sandbox architecture for local and VPS deployments.

1. **Create a Vercel Token:**
   - Go to **vercel.com → Settings → Tokens** → create a token (`VERCEL_TOKEN`).
   - Optionally grab your **Project ID** (`VERCEL_PROJECT_ID`, from Vercel project *Settings → General*).
2. **Deploy the Backend on [Render](https://render.com) (Free):**
   - Connect your GitHub repo → **New → Blueprint** → Render reads [`render.yaml`](render.yaml) automatically.
   - Enter `VERCEL_TOKEN` (and `VERCEL_PROJECT_ID` if required; leave `VERCEL_TEAM_ID` blank for personal Hobby accounts).
   - Click **Apply** and copy your live backend URL (e.g., `https://aegisrun-api.onrender.com`).
3. **Deploy the Frontend on [Vercel](https://vercel.com) (Free):**
   - Import the same GitHub repo → set **Root Directory** to `frontend`.
   - Add environment variable: `VITE_API_BASE` = `https://aegisrun-api.onrender.com`
   - Click **Deploy** — [`frontend/vercel.json`](frontend/vercel.json) handles SPA routing automatically.

*(Supported `SANDBOX_DRIVER` values: `docker` [default], `vercel` [Firecracker microVMs], `judge0` [with optional RapidAPI key], `wandbox`.)*

---

## Production Deployment (24/7 Linux VPS)

Because `cmd/worker` spawns real Docker containers via `/var/run/docker.sock`, deploy the full stack on any Ubuntu 22.04/24.04 VPS (2+ GB RAM recommended):

```bash
# 1. Install Docker
curl -fsSL https://get.docker.com | sh

# 2. Clone & prepare environment
git clone <your-repo-url> aegisrun && cd aegisrun
cp .env.prod.example .env

# 3. Pull/build the 4 sandbox images
sh docker/pull-sandboxes.sh

# 4. Launch Redis + API + Worker + Frontend (available at http://YOUR_SERVER_IP)
docker compose -f docker-compose.prod.yml up -d --build
```

**Optional automatic HTTPS (with a domain):**
1. Point your domain's DNS `A` record to `YOUR_SERVER_IP`.
2. In `.env`, set:
   ```env
   DOMAIN=aegisrun.yourdomain.com
   ALLOWED_ORIGINS=https://aegisrun.yourdomain.com
   FRONTEND_PORT=127.0.0.1:8081
   ```
3. Start with the `https` profile:
   ```bash
   docker compose -f docker-compose.prod.yml --profile https up -d --build
   ```

---

## Roadmap

- [x] **Phase 1:** Core Docker sandbox engine (`python`, `cpp`, `java`, `go`), judge grader, unit tests, and 10/10 live `cmd/sandbox-test` verification
- [x] **Phase 2:** Redis 7 queue + Pub/Sub, Gin REST API, race-free Gorilla WebSocket hub, and bounded goroutine worker pool
- [x] **Phase 3:** React + TypeScript + Vite + Tailwind + Monaco Editor 3-pane IDE (+ optional PostgreSQL persistence next)
- [ ] **Phase 4:** Container warm-pooling & live worker telemetry metrics

