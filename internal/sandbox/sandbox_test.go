package sandbox

import (
	"encoding/base64"
	"strings"
	"testing"
	"time"

	"aegisrun/internal/models"
)

func TestGetLanguageSpec(t *testing.T) {
	tests := []struct {
		input         models.Language
		wantImage     string
		wantBuild     bool
		wantErr       bool
	}{
		{models.LanguagePython, "python:3.11-alpine", false, false},
		{"  PYTHON  ", "python:3.11-alpine", false, false},
		{models.LanguageCPP, "gcc:13-bookworm", true, false},
		{models.LanguageJava, "eclipse-temurin:17-alpine", true, false},
		{models.LanguageGo, "aegisrun-go:1.22-alpine", true, false},
		{"ruby", "", false, true},
		{"", "", false, true},
	}

	for _, tc := range tests {
		spec, err := GetLanguageSpec(tc.input)
		if tc.wantErr {
			if err == nil {
				t.Errorf("GetLanguageSpec(%q): expected error, got nil", tc.input)
			}
			continue
		}
		if err != nil {
			t.Fatalf("GetLanguageSpec(%q): unexpected error: %v", tc.input, err)
		}
		if spec.Image != tc.wantImage {
			t.Errorf("GetLanguageSpec(%q).Image = %q, want %q", tc.input, spec.Image, tc.wantImage)
		}
		if spec.RequiresBuild != tc.wantBuild {
			t.Errorf("GetLanguageSpec(%q).RequiresBuild = %v, want %v", tc.input, spec.RequiresBuild, tc.wantBuild)
		}
	}
}

func TestBase64PayloadInjectionSafety(t *testing.T) {
	malicious := "'; rm -rf /; $(whoami) `id` && echo pwned\n\"quoted\""
	spec, err := GetLanguageSpec(models.LanguagePython)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	writeCmd := BuildWriteSourceCmd(spec, malicious)
	if len(writeCmd) != 3 || writeCmd[0] != "sh" || writeCmd[1] != "-c" {
		t.Fatalf("unexpected write command shape: %v", writeCmd)
	}
	wantB64 := base64.StdEncoding.EncodeToString([]byte(malicious))
	if !strings.Contains(writeCmd[2], wantB64) {
		t.Errorf("write command does not contain expected base64 payload")
	}
	if strings.Contains(writeCmd[2], "rm -rf") || strings.Contains(writeCmd[2], "$(whoami)") || strings.Contains(writeCmd[2], "`id`") {
		t.Errorf("write command leaked raw shell metacharacters: %s", writeCmd[2])
	}

	runCmd := BuildRunCmd(spec, malicious)
	if !strings.Contains(runCmd[2], wantB64) {
		t.Errorf("run command does not contain expected base64 stdin payload")
	}
	if strings.Contains(runCmd[2], "rm -rf") || strings.Contains(runCmd[2], "$(whoami)") {
		t.Errorf("run command leaked raw stdin metacharacters: %s", runCmd[2])
	}
}

func TestValidatePayloadSizes(t *testing.T) {
	if err := ValidatePayloadSizes("print('ok')", "1 2\n"); err != nil {
		t.Errorf("expected valid sizes, got %v", err)
	}
	if err := ValidatePayloadSizes(strings.Repeat("a", MaxSourceBytes+1), ""); err == nil {
		t.Error("expected error for oversized source code")
	}
	if err := ValidatePayloadSizes("", strings.Repeat("b", MaxStdinBytes+1)); err == nil {
		t.Error("expected error for oversized stdin")
	}
}

func TestBuildContainerAndHostSecurityConfig(t *testing.T) {
	spec, _ := GetLanguageSpec(models.LanguageCPP)
	cfg := (Config{}).withDefaults()

	cCfg := buildContainerConfig(spec, 10*time.Second)
	if !cCfg.NetworkDisabled {
		t.Error("NetworkDisabled must be true")
	}
	if cCfg.Tty {
		t.Error("Tty must be false so stdcopy.StdCopy can demultiplex stdout/stderr")
	}
	if cCfg.Image != "gcc:13-bookworm" {
		t.Errorf("unexpected image: %s", cCfg.Image)
	}

	hCfg := buildHostConfig(cfg)
	const wantMem int64 = 128 * 1024 * 1024
	if hCfg.Resources.Memory != wantMem {
		t.Errorf("Memory = %d, want %d", hCfg.Resources.Memory, wantMem)
	}
	if hCfg.Resources.MemorySwap != wantMem {
		t.Errorf("MemorySwap = %d, want %d (swap must be disabled)", hCfg.Resources.MemorySwap, wantMem)
	}
	if hCfg.Resources.NanoCPUs != 500_000_000 {
		t.Errorf("NanoCPUs = %d, want 500000000", hCfg.Resources.NanoCPUs)
	}
	if hCfg.Resources.PidsLimit == nil || *hCfg.Resources.PidsLimit != 50 {
		t.Errorf("PidsLimit = %v, want 50", hCfg.Resources.PidsLimit)
	}
	if hCfg.AutoRemove {
		t.Error("AutoRemove should be false so explicit defer ContainerRemove handles cleanup after inspection")
	}
}

func TestBuildCompileCmd(t *testing.T) {
	pySpec, _ := GetLanguageSpec(models.LanguagePython)
	if BuildCompileCmd(pySpec) != nil {
		t.Error("expected nil compile command for Python")
	}

	cppSpec, _ := GetLanguageSpec(models.LanguageCPP)
	if cmd := BuildCompileCmd(cppSpec); len(cmd) != 3 || !strings.Contains(cmd[2], "g++") {
		t.Errorf("unexpected C++ compile command: %v", cmd)
	}

	javaSpec, _ := GetLanguageSpec(models.LanguageJava)
	if cmd := BuildCompileCmd(javaSpec); len(cmd) != 3 || !strings.Contains(cmd[2], "javac") || !strings.Contains(cmd[2], "-J-Xmx64m") {
		t.Errorf("unexpected Java compile command: %v", cmd)
	}
	if javaSpec.SourcePath != "/tmp/Main.java" {
		t.Errorf("Java SourcePath = %q, want /tmp/Main.java", javaSpec.SourcePath)
	}
	if runCmd := BuildRunCmd(javaSpec, "1 2\n"); !strings.Contains(runCmd[2], "-Xmx64m") || !strings.Contains(runCmd[2], "Main") {
		t.Errorf("unexpected Java run command: %v", runCmd)
	}

	goSpec, _ := GetLanguageSpec(models.LanguageGo)
	if cmd := BuildCompileCmd(goSpec); len(cmd) != 3 || !strings.Contains(cmd[2], "go build") {
		t.Errorf("unexpected Go compile command: %v", cmd)
	}
}

func TestLimitedBufferTruncation(t *testing.T) {
	lb := newLimitedBuffer(8)
	n, err := lb.Write([]byte("hello "))
	if err != nil || n != 6 {
		t.Fatalf("first write: n=%d err=%v", n, err)
	}
	n, err = lb.Write([]byte("world!"))
	if err != nil || n != 6 {
		t.Fatalf("second write: n=%d err=%v", n, err)
	}
	if !lb.truncated {
		t.Error("expected truncated flag to be true")
	}
	if got := lb.String(); got != "hello wo" {
		t.Errorf("got %q, want %q", got, "hello wo")
	}
}

