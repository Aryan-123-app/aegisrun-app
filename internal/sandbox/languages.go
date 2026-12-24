package sandbox

import (
	"encoding/base64"
	"fmt"
	"strings"

	"aegisrun/internal/models"
)

const (
	// sourceInputPath is the isolated path where base64-decoded stdin is written inside the container.
	sourceInputPath = "/tmp/input.txt"

	// MaxSourceBytes caps raw source payload size to stay well below Linux ARG_MAX after base64 encoding.
	MaxSourceBytes = 64 * 1024 // 64 KB
	// MaxStdinBytes caps raw stdin payload size to stay well below Linux ARG_MAX after base64 encoding.
	MaxStdinBytes = 64 * 1024 // 64 KB
)

// LanguageSpec defines the Docker base image, file layout, and shell commands for a runtime.
type LanguageSpec struct {
	Language       models.Language
	Image          string
	SourcePath     string
	BinaryPath     string
	RequiresBuild  bool
	CompileCommand string
	RunCommand     string
}

var supportedLanguages = map[models.Language]LanguageSpec{
	models.LanguagePython: {
		Language:      models.LanguagePython,
		Image:         "python:3.11-alpine",
		SourcePath:    "/tmp/solution.py",
		RequiresBuild: false,
		RunCommand:    "python3 -u /tmp/solution.py",
	},
	models.LanguageCPP: {
		Language:       models.LanguageCPP,
		Image:          "gcc:13-alpine",
		SourcePath:     "/tmp/solution.cpp",
		BinaryPath:     "/tmp/solution",
		RequiresBuild:  true,
		CompileCommand: "g++ -O2 -std=c++17 -pipe -o /tmp/solution /tmp/solution.cpp",
		RunCommand:     "/tmp/solution",
	},
	models.LanguageJava: {
		Language:       models.LanguageJava,
		Image:          "eclipse-temurin:17-alpine",
		SourcePath:     "/tmp/Main.java",
		BinaryPath:     "/tmp/Main.class",
		RequiresBuild:  true,
		CompileCommand: "javac -J-Xms16m -J-Xmx64m -J-XX:+UseSerialGC -J-XX:MaxMetaspaceSize=48m -d /tmp /tmp/Main.java",
		RunCommand:     "java -Xms16m -Xmx64m -XX:+UseSerialGC -XX:ActiveProcessorCount=1 -XX:MaxMetaspaceSize=32m -XX:CompressedClassSpaceSize=16m -cp /tmp Main",
	},
	models.LanguageGo: {
		Language:       models.LanguageGo,
		Image:          "golang:1.22-alpine",
		SourcePath:     "/tmp/solution.go",
		BinaryPath:     "/tmp/solution",
		RequiresBuild:  true,
		CompileCommand: "CGO_ENABLED=0 GOMAXPROCS=1 GOCACHE=/tmp/go-cache go build -p 1 -o /tmp/solution /tmp/solution.go",
		RunCommand:     "/tmp/solution",
	},
}

// GetLanguageSpec resolves a language identifier (case-insensitive) to its sandbox spec.
func GetLanguageSpec(lang models.Language) (LanguageSpec, error) {
	normalized := models.Language(strings.ToLower(strings.TrimSpace(string(lang))))
	spec, ok := supportedLanguages[normalized]
	if !ok {
		return LanguageSpec{}, fmt.Errorf("unsupported language: %q (supported: python, cpp, java, go)", lang)
	}
	return spec, nil
}

// SupportedLanguages returns the list of supported sandbox languages.
func SupportedLanguages() []models.Language {
	return []models.Language{
		models.LanguagePython,
		models.LanguageCPP,
		models.LanguageJava,
		models.LanguageGo,
	}
}

// ValidatePayloadSizes verifies source and stdin fit safely within ARG_MAX after base64 expansion.
func ValidatePayloadSizes(source, stdin string) error {
	if len(source) > MaxSourceBytes {
		return fmt.Errorf("source code size (%d bytes) exceeds limit of %d bytes", len(source), MaxSourceBytes)
	}
	if len(stdin) > MaxStdinBytes {
		return fmt.Errorf("stdin size (%d bytes) exceeds limit of %d bytes", len(stdin), MaxStdinBytes)
	}
	return nil
}

// buildWriteFileShellCmd returns a POSIX shell snippet that safely writes base64-encoded
// content to targetPath without risking shell injection or volume-mount issues.
func buildWriteFileShellCmd(content, targetPath string) string {
	encoded := base64.StdEncoding.EncodeToString([]byte(content))
	return fmt.Sprintf("printf '%%s' '%s' | base64 -d > %s", encoded, targetPath)
}

// BuildWriteSourceCmd constructs the container shell command to write user source code.
func BuildWriteSourceCmd(spec LanguageSpec, sourceCode string) []string {
	return []string{"sh", "-c", buildWriteFileShellCmd(sourceCode, spec.SourcePath)}
}

// BuildCompileCmd constructs the container shell command to compile user source code.
// It returns nil for interpreted languages.
func BuildCompileCmd(spec LanguageSpec) []string {
	if !spec.RequiresBuild {
		return nil
	}
	return []string{"sh", "-c", spec.CompileCommand}
}

// BuildRunCmd constructs the container shell command that injects base64-encoded stdin
// and executes the user's program with stdin redirected from /tmp/input.txt.
func BuildRunCmd(spec LanguageSpec, stdin string) []string {
	script := fmt.Sprintf("%s && exec %s < %s", buildWriteFileShellCmd(stdin, sourceInputPath), spec.RunCommand, sourceInputPath)
	return []string{"sh", "-c", script}
}

