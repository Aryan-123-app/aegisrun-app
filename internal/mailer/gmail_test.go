package mailer

import (
	"strings"
	"testing"
	"time"
)

func TestDisabledMailerIsNoOp(t *testing.T) {
	m := New(Config{})
	if m.Enabled() {
		t.Fatal("expected empty config mailer to be disabled")
	}
	if err := m.SendWelcome("a@b.com", "Alice", ""); err != nil {
		t.Errorf("SendWelcome should no-op when disabled, got %v", err)
	}
	if err := m.SendPasswordReset("a@b.com", "123456"); err != nil {
		t.Errorf("SendPasswordReset should no-op when disabled, got %v", err)
	}
	if err := m.SendContactMessage("Alice", "a@b.com", "Bug", "hi"); err == nil {
		t.Error("SendContactMessage should return error when disabled")
	}
}

func TestAppPasswordWhitespaceStripped(t *testing.T) {
	m := New(Config{User: "bot@gmail.com", Pass: "abcd efgh ijkl mnop"})
	if !m.Enabled() {
		t.Fatal("expected mailer to be enabled")
	}
	if m.cfg.Pass != "abcdefghijklmnop" {
		t.Errorf("expected spaces stripped from Gmail App Password, got %q", m.cfg.Pass)
	}
}

func TestBuildMIMEMessageSanitizesHeadersAndMultipart(t *testing.T) {
	raw := string(buildMIMEMessage(
		"bot@gmail.com",
		"victim@example.com\r\nBcc: evil@attacker.com",
		"reply@example.com\nInjected: 1",
		"Hello\r\nX-Evil: true",
		"Plain text body",
		"<p>Hi</p>",
	))
	if strings.Contains(raw, "\r\nBcc:") || strings.Contains(raw, "\r\nInjected:") || strings.Contains(raw, "\r\nX-Evil:") {
		t.Errorf("SMTP header injection leaked into MIME message:\n%s", raw)
	}
	if !strings.Contains(raw, "From: AegisRun <bot@gmail.com>\r\n") {
		t.Errorf("unexpected From header in:\n%s", raw)
	}
	if !strings.Contains(raw, "Content-Type: multipart/alternative; boundary=") {
		t.Errorf("expected multipart/alternative header in:\n%s", raw)
	}
	if !strings.Contains(raw, "Content-Type: text/plain; charset=\"UTF-8\"") {
		t.Errorf("expected text/plain part")
	}
	if !strings.Contains(raw, "Content-Type: text/html; charset=\"UTF-8\"") {
		t.Errorf("expected text/html part")
	}
	if !strings.Contains(raw, "Message-ID: <") || !strings.Contains(raw, "Date: ") {
		t.Errorf("expected Message-ID and Date headers")
	}
}

func TestTemplatesEscapeUserInputAndSanitizeURL(t *testing.T) {
	textW, htmlW := buildWelcomeEmail(`<script>alert(1)</script>`, `javascript:alert(1)`)
	if strings.Contains(htmlW, "<script>") {
		t.Errorf("welcome HTML did not escape script tag")
	}
	if strings.Contains(htmlW, "javascript:") {
		t.Errorf("welcome HTML allowed unsafe javascript: URL")
	}
	if !strings.Contains(textW, defaultAppURL) {
		t.Errorf("welcome text should fall back to defaultAppURL")
	}

	textR, htmlR := buildPasswordResetEmail("482910")
	if !strings.Contains(textR, "482910") || !strings.Contains(htmlR, "482910") {
		t.Errorf("password reset email missing OTP code")
	}

	_, htmlC := buildContactEmail("<b>Eve</b>", "eve@example.com", "Help", "<img src=x>", time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC))
	if strings.Contains(htmlC, "<img src=x>") || strings.Contains(htmlC, "<b>Eve</b>") {
		t.Errorf("contact HTML did not escape user content")
	}
	if !strings.Contains(htmlC, "mailto:eve@example.com") {
		t.Errorf("contact HTML missing mailto reply link")
	}
}

