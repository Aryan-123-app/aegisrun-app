FROM golang:1.22-alpine

# Pre-warm the Go standard library build cache for CGO_ENABLED=0 so ephemeral
# sandbox containers (128 MB RAM, 0.5 vCPU, 5s compile timeout) compile user
# submissions in milliseconds instead of rebuilding stdlib from scratch.
ENV CGO_ENABLED=0
RUN go build std

