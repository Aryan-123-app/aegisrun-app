package mailer

import (
	"bytes"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/smtp"
	"net/url"
	"strings"
	"time"
)

const (
	defaultAppURL    = "https://aegisrun.vercel.app"
	defaultBrevoURL  = "https://api.brevo.com/v3/smtp/email"
	defaultResendURL = "https://api.resend.com/emails"
	defaultSender    = "QODEX"
	defaultTagline   = "Where Logic earns its worth."
)

var mailerHTTPClient = &http.Client{Timeout: 12 * time.Second}

// Config holds email transport settings.
// On hosts that block outbound SMTP ports (like Render Free), configure BrevoAPIKey or ResendAPIKey to send over HTTPS (port 443).
type Config struct {
	Host         string
	Port         string
	User         string
	Pass         string
	From         string
	SupportTo    string
	BrevoAPIKey  string
	BrevoURL     string
	ResendAPIKey string
	ResendURL    string
}

// Mailer sends transactional multipart (plain-text + HTML) emails via Brevo HTTPS API,
// Resend HTTPS API, or SMTP (Gmail App Password compatible).
type Mailer struct {
	cfg Config
}

// New creates a Mailer. Priority: Brevo HTTPS API > Resend HTTPS API > SMTP.
// If no transport is configured, Enabled() returns false and sends become safe no-ops.
func New(cfg Config) *Mailer {
	cfg.Host = strings.TrimSpace(cfg.Host)
	if cfg.Host == "" {
		cfg.Host = "smtp.gmail.com"
	}
	cfg.Port = strings.TrimSpace(cfg.Port)
	if cfg.Port == "" {
		cfg.Port = "587"
	}
	cfg.User = strings.TrimSpace(cfg.User)
	// Strip spaces that Google inserts when copying 16-char App Passwords.
	cfg.Pass = strings.ReplaceAll(strings.TrimSpace(cfg.Pass), " ", "")
	cfg.BrevoAPIKey = strings.TrimSpace(cfg.BrevoAPIKey)
	cfg.BrevoURL = strings.TrimSpace(cfg.BrevoURL)
	if cfg.BrevoURL == "" {
		cfg.BrevoURL = defaultBrevoURL
	}
	cfg.ResendAPIKey = strings.TrimSpace(cfg.ResendAPIKey)
	cfg.ResendURL = strings.TrimSpace(cfg.ResendURL)
	if cfg.ResendURL == "" {
		cfg.ResendURL = defaultResendURL
	}
	cfg.From = strings.TrimSpace(cfg.From)
	if cfg.From == "" {
		if cfg.User != "" {
			cfg.From = cfg.User
		} else if cfg.ResendAPIKey != "" && cfg.BrevoAPIKey == "" {
			cfg.From = "onboarding@resend.dev"
		}
	}
	cfg.SupportTo = strings.TrimSpace(cfg.SupportTo)
	if cfg.SupportTo == "" {
		if cfg.User != "" {
			cfg.SupportTo = cfg.User
		} else {
			cfg.SupportTo = parseEmailOnly(cfg.From)
		}
	}
	return &Mailer{cfg: cfg}
}

// Transport reports the active delivery backend: "brevo", "resend", "smtp", or "".
func (m *Mailer) Transport() string {
	if m == nil {
		return ""
	}
	if m.cfg.BrevoAPIKey != "" && parseEmailOnly(m.cfg.From) != "" {
		return "brevo"
	}
	if m.cfg.ResendAPIKey != "" && parseEmailOnly(m.cfg.From) != "" {
		return "resend"
	}
	if m.cfg.User != "" && m.cfg.Pass != "" {
		return "smtp"
	}
	return ""
}

// Enabled reports whether an email transport is configured.
func (m *Mailer) Enabled() bool {
	return m.Transport() != ""
}

// SendWelcome dispatches a welcome email to a newly registered user.
func (m *Mailer) SendWelcome(toEmail, username, appURL string) error {
	if !m.Enabled() {
		return nil
	}
	subject := "Welcome to QODEX"
	textBody, htmlBody := buildWelcomeEmail(username, appURL)
	return m.sendMultipart(toEmail, "", subject, textBody, htmlBody)
}

// SendPasswordReset emails a 6-digit password reset code.
func (m *Mailer) SendPasswordReset(toEmail, code string) error {
	if !m.Enabled() {
		return nil
	}
	subject := "Your QODEX verification code"
	textBody, htmlBody := buildPasswordResetEmail(code)
	return m.sendMultipart(toEmail, "", subject, textBody, htmlBody)
}

// SendContactMessage forwards a user feedback/support submission to SUPPORT_TO_EMAIL with Reply-To set.
func (m *Mailer) SendContactMessage(senderName, senderEmail, subject, message string) error {
	if !m.Enabled() {
		return fmt.Errorf("email service is not configured")
	}
	cleanSubj := stripCRLF(subject)
	if cleanSubj == "" {
		cleanSubj = "Support request"
	}
	mailSubject := "[QODEX] " + cleanSubj
	textBody, htmlBody := buildContactEmail(senderName, senderEmail, cleanSubj, message, time.Now().UTC())
	return m.sendMultipart(m.cfg.SupportTo, stripCRLF(senderEmail), mailSubject, textBody, htmlBody)
}

// SendAsync executes a send function in a background goroutine and logs failures without failing HTTP requests.
func SendAsync(label string, fn func() error) {
	go func() {
		if err := fn(); err != nil {
			log.Printf("[mailer] %s failed: %v", label, err)
		}
	}()
}

func sanitizeHTTPURL(raw string) string {
	trimmed := stripCRLF(raw)
	if trimmed == "" {
		return defaultAppURL
	}
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return defaultAppURL
	}
	return u.String()
}

func buildWelcomeEmail(username, appURL string) (string, string) {
	name := stripCRLF(username)
	if name == "" {
		name = "there"
	}
	link := sanitizeHTTPURL(appURL)

	safeName := html.EscapeString(name)
	safeLink := html.EscapeString(link)

	textBody := fmt.Sprintf(
		"Hi %s,\n\n"+
			"Welcome to QODEX. Your account is set up and ready to use.\n\n"+
			"Open your workspace:\n%s\n\n"+
			"What is included:\n"+
			"- Languages: Python, C++, Java, and Go\n"+
			"- Sync: Solved progress, bookmarks, and saved drafts across devices\n"+
			"- Execution: Isolated test-case runs with compilation and runtime output\n\n"+
			"You received this email because a QODEX account was created with this address.\n"+
			"If this wasn't you, you can safely ignore this message.\n\n"+
			"— The QODEX Team\n"+
			defaultTagline+"\n",
		name, link,
	)

	content := fmt.Sprintf(`
		<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:600;letter-spacing:-0.02em;color:#111827;">
			Welcome to QODEX
		</h1>
		<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#374151;">
			Hi %s,
		</p>
		<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#374151;">
			Your account is ready. You can start solving problems right away, and your drafts, bookmarks, and submission history will stay synced whenever you sign in.
		</p>
		<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
			<tr>
				<td align="center" bgcolor="#111827" style="border-radius:6px;">
					<a href="%s" target="_blank" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:6px;">
						Open workspace
					</a>
				</td>
			</tr>
		</table>
		<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%" style="border-top:1px solid #e5e7eb;margin:0 0 22px;">
			<tr>
				<td style="padding:14px 0;border-bottom:1px solid #f3f4f6;font-size:13px;font-weight:600;color:#111827;width:132px;vertical-align:top;">Languages</td>
				<td style="padding:14px 0;border-bottom:1px solid #f3f4f6;font-size:13px;line-height:1.5;color:#4b5563;vertical-align:top;">Python, C++, Java, and Go</td>
			</tr>
			<tr>
				<td style="padding:14px 0;border-bottom:1px solid #f3f4f6;font-size:13px;font-weight:600;color:#111827;vertical-align:top;">Account sync</td>
				<td style="padding:14px 0;border-bottom:1px solid #f3f4f6;font-size:13px;line-height:1.5;color:#4b5563;vertical-align:top;">Solved badges, bookmarks, and code drafts across devices</td>
			</tr>
			<tr>
				<td style="padding:14px 0;border-bottom:1px solid #e5e7eb;font-size:13px;font-weight:600;color:#111827;vertical-align:top;">Execution</td>
				<td style="padding:14px 0;border-bottom:1px solid #e5e7eb;font-size:13px;line-height:1.5;color:#4b5563;vertical-align:top;">Isolated runs with stdout, stderr, runtime, and verdict details</td>
			</tr>
		</table>
		<p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">
			Button not working? Paste this link into your browser:<br />
			<a href="%s" style="color:#111827;text-decoration:underline;word-break:break-all;">%s</a>
		</p>
	`, safeName, safeLink, safeLink, safeLink)

	footer := "You received this email because an account was registered on QODEX with this email address. If you didn't sign up, you can safely ignore this message."
	htmlBody := wrapEmailLayout(
		"Your QODEX account is ready. Open your workspace to start coding.",
		content,
		footer,
		link,
	)
	return textBody, htmlBody
}

func buildPasswordResetEmail(code string) (string, string) {
	cleanCode := stripCRLF(code)
	safeCode := html.EscapeString(cleanCode)

	textBody := fmt.Sprintf(
		"Reset your QODEX password\n\n"+
			"Use the verification code below to reset your password:\n\n"+
			"    %s\n\n"+
			"This code expires in 15 minutes and can only be used once.\n\n"+
			"If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.\n\n"+
			"— QODEX Security\n",
		cleanCode,
	)

	content := fmt.Sprintf(`
		<h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;font-weight:600;letter-spacing:-0.02em;color:#111827;">
			Reset your password
		</h1>
		<p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#374151;">
			We received a request to reset the password for your QODEX account. Enter the verification code below to choose a new password.
		</p>
		<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%" style="margin:0 0 20px;">
			<tr>
				<td align="center" bgcolor="#f8fafc" style="padding:20px 16px;border:1px solid #d1d5db;border-radius:8px;">
					<div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono','Courier New',monospace;font-size:32px;line-height:1.1;font-weight:700;letter-spacing:10px;color:#111827;padding-left:10px;">
						%s
					</div>
				</td>
			</tr>
		</table>
		<p style="margin:0 0 22px;font-size:13px;line-height:1.6;color:#6b7280;text-align:center;">
			This code expires in <strong style="color:#374151;">15 minutes</strong> and can only be used once.
		</p>
		<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%" style="border-top:1px solid #e5e7eb;">
			<tr>
				<td style="padding-top:18px;">
					<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%">
						<tr>
							<td style="border-left:3px solid #d1d5db;padding:2px 0 2px 14px;font-size:13px;line-height:1.6;color:#4b5563;">
								<strong style="color:#111827;">Didn't request this?</strong> You can ignore this email. Your password won't change unless someone enters this verification code.
							</td>
						</tr>
					</table>
				</td>
			</tr>
		</table>
	`, safeCode)

	footer := "This is an automated security message from QODEX. Please do not share this verification code with anyone."
	htmlBody := wrapEmailLayout(
		fmt.Sprintf("Your verification code is %s. It expires in 15 minutes.", cleanCode),
		content,
		footer,
		defaultAppURL,
	)
	return textBody, htmlBody
}

func buildContactEmail(senderName, senderEmail, subject, message string, receivedAt time.Time) (string, string) {
	cleanName := stripCRLF(senderName)
	cleanEmail := stripCRLF(senderEmail)
	cleanSubj := stripCRLF(subject)
	if cleanSubj == "" {
		cleanSubj = "Support request"
	}
	cleanMsg := strings.ReplaceAll(strings.TrimSpace(message), "\r\n", "\n")
	timestamp := receivedAt.UTC().Format("Jan 2, 2006 · 15:04 UTC")

	textBody := fmt.Sprintf(
		"New support request from QODEX\n\n"+
			"From:     %s <%s>\n"+
			"Subject:  %s\n"+
			"Received: %s\n\n"+
			"%s\n\n"+
			"---\nReply directly to this email to respond to %s.\n",
		cleanName, cleanEmail, cleanSubj, timestamp, cleanMsg, cleanName,
	)

	safeName := html.EscapeString(cleanName)
	safeEmail := html.EscapeString(cleanEmail)
	safeSubj := html.EscapeString(cleanSubj)
	safeMsg := html.EscapeString(cleanMsg)

	content := fmt.Sprintf(`
		<p style="margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;">
			Support request
		</p>
		<h1 style="margin:0 0 20px;font-size:20px;line-height:1.35;font-weight:600;letter-spacing:-0.015em;color:#111827;">
			%s
		</h1>
		<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%" style="border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;margin:0 0 20px;">
			<tr>
				<td style="padding:10px 0;font-size:13px;color:#6b7280;width:88px;vertical-align:top;border-bottom:1px solid #f3f4f6;">From</td>
				<td style="padding:10px 0;font-size:13px;color:#111827;font-weight:500;vertical-align:top;border-bottom:1px solid #f3f4f6;">%s</td>
			</tr>
			<tr>
				<td style="padding:10px 0;font-size:13px;color:#6b7280;vertical-align:top;border-bottom:1px solid #f3f4f6;">Reply-To</td>
				<td style="padding:10px 0;font-size:13px;color:#111827;vertical-align:top;border-bottom:1px solid #f3f4f6;">
					<a href="mailto:%s" style="color:#111827;text-decoration:underline;">%s</a>
				</td>
			</tr>
			<tr>
				<td style="padding:10px 0;font-size:13px;color:#6b7280;vertical-align:top;">Received</td>
				<td style="padding:10px 0;font-size:13px;color:#374151;vertical-align:top;">%s</td>
			</tr>
		</table>
		<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%">
			<tr>
				<td bgcolor="#f9fafb" style="padding:16px 18px;border:1px solid #e5e7eb;border-radius:6px;font-size:14px;line-height:1.65;color:#1f2937;white-space:pre-wrap;word-break:break-word;">%s</td>
			</tr>
		</table>
	`, safeSubj, safeName, safeEmail, safeEmail, html.EscapeString(timestamp), safeMsg)

	footer := fmt.Sprintf("Submitted via the QODEX contact form. Reply directly to this email to respond to %s.", safeName)
	htmlBody := wrapEmailLayout(
		fmt.Sprintf("%s: %s", cleanName, cleanSubj),
		content,
		footer,
		defaultAppURL,
	)
	return textBody, htmlBody
}

func (m *Mailer) sendMultipart(to, replyTo, subject, textBody, htmlBody string) error {
	switch m.Transport() {
	case "brevo":
		return m.sendViaBrevo(to, replyTo, subject, textBody, htmlBody)
	case "resend":
		return m.sendViaResend(to, replyTo, subject, textBody, htmlBody)
	case "smtp":
		return m.sendViaSMTP(to, replyTo, subject, textBody, htmlBody)
	default:
		return fmt.Errorf("email service is not configured")
	}
}

func parseEmailOnly(from string) string {
	clean := stripCRLF(from)
	if start := strings.Index(clean, "<"); start >= 0 {
		if end := strings.Index(clean[start+1:], ">"); end >= 0 {
			return strings.TrimSpace(clean[start+1 : start+1+end])
		}
	}
	return clean
}

func (m *Mailer) sendViaBrevo(to, replyTo, subject, textBody, htmlBody string) error {
	type brevoParty struct {
		Email string `json:"email"`
		Name  string `json:"name,omitempty"`
	}
	payload := struct {
		Sender      brevoParty   `json:"sender"`
		To          []brevoParty `json:"to"`
		ReplyTo     *brevoParty  `json:"replyTo,omitempty"`
		Subject     string       `json:"subject"`
		HTMLContent string       `json:"htmlContent"`
		TextContent string       `json:"textContent"`
	}{
		Sender:      brevoParty{Name: defaultSender, Email: parseEmailOnly(m.cfg.From)},
		To:          []brevoParty{{Email: stripCRLF(to)}},
		Subject:     stripCRLF(subject),
		HTMLContent: htmlBody,
		TextContent: textBody,
	}
	if cleanReply := stripCRLF(replyTo); cleanReply != "" {
		payload.ReplyTo = &brevoParty{Email: cleanReply}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("brevo marshal: %w", err)
	}
	req, err := http.NewRequest(http.MethodPost, m.cfg.BrevoURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("brevo request: %w", err)
	}
	req.Header.Set("accept", "application/json")
	req.Header.Set("content-type", "application/json")
	req.Header.Set("api-key", m.cfg.BrevoAPIKey)

	resp, err := mailerHTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("brevo send: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("brevo HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	return nil
}

func (m *Mailer) sendViaResend(to, replyTo, subject, textBody, htmlBody string) error {
	payload := struct {
		From    string   `json:"from"`
		To      []string `json:"to"`
		ReplyTo string   `json:"reply_to,omitempty"`
		Subject string   `json:"subject"`
		HTML    string   `json:"html"`
		Text    string   `json:"text"`
	}{
		From:    formatFromHeader(m.cfg.From),
		To:      []string{stripCRLF(to)},
		ReplyTo: stripCRLF(replyTo),
		Subject: stripCRLF(subject),
		HTML:    htmlBody,
		Text:    textBody,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("resend marshal: %w", err)
	}
	req, err := http.NewRequest(http.MethodPost, m.cfg.ResendURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("resend request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+m.cfg.ResendAPIKey)

	resp, err := mailerHTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("resend send: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("resend HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	return nil
}

func (m *Mailer) sendViaSMTP(to, replyTo, subject, textBody, htmlBody string) error {
	msg := buildMIMEMessage(m.cfg.From, to, replyTo, subject, textBody, htmlBody)
	addr := net.JoinHostPort(m.cfg.Host, m.cfg.Port)

	dialer := &net.Dialer{Timeout: 10 * time.Second}
	var conn net.Conn
	var err error
	if m.cfg.Port == "465" {
		tlsDialer := &tls.Dialer{
			NetDialer: dialer,
			Config:    &tls.Config{ServerName: m.cfg.Host, MinVersion: tls.VersionTLS12},
		}
		conn, err = tlsDialer.Dial("tcp", addr)
	} else {
		conn, err = dialer.Dial("tcp", addr)
	}
	if err != nil {
		return fmt.Errorf("smtp dial %s: %w", addr, err)
	}
	client, err := smtp.NewClient(conn, m.cfg.Host)
	if err != nil {
		_ = conn.Close()
		return fmt.Errorf("smtp client: %w", err)
	}
	defer client.Close()

	if m.cfg.Port != "465" {
		if ok, _ := client.Extension("STARTTLS"); ok {
			tlsCfg := &tls.Config{ServerName: m.cfg.Host, MinVersion: tls.VersionTLS12}
			if err := client.StartTLS(tlsCfg); err != nil {
				return fmt.Errorf("smtp starttls: %w", err)
			}
		}
	}

	auth := smtp.PlainAuth("", m.cfg.User, m.cfg.Pass, m.cfg.Host)
	if err := client.Auth(auth); err != nil {
		return fmt.Errorf("smtp auth: %w", err)
	}
	if err := client.Mail(m.cfg.User); err != nil {
		return fmt.Errorf("smtp mail from: %w", err)
	}
	if err := client.Rcpt(stripCRLF(to)); err != nil {
		return fmt.Errorf("smtp rcpt to: %w", err)
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp data: %w", err)
	}
	if _, err := w.Write(msg); err != nil {
		_ = w.Close()
		return fmt.Errorf("smtp write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp close data: %w", err)
	}
	return client.Quit()
}

func randomHex(nBytes int) string {
	raw := make([]byte, nBytes)
	if _, err := rand.Read(raw); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(raw)
}

func encodeQuotedPrintable(s string) string {
	var buf bytes.Buffer
	w := quotedprintable.NewWriter(&buf)
	_, _ = w.Write([]byte(s))
	_ = w.Close()
	return buf.String()
}

func messageIDDomain(from string) string {
	clean := stripCRLF(from)
	if at := strings.LastIndex(clean, "@"); at >= 0 {
		domain := strings.TrimRight(clean[at+1:], "> ")
		if domain != "" {
			return domain
		}
	}
	return "qodex.app"
}

func buildMIMEMessage(from, to, replyTo, subject, textBody, htmlBody string) []byte {
	boundary := "qodex_" + randomHex(12)
	msgID := "<" + randomHex(12) + "@" + messageIDDomain(from) + ">"

	var b strings.Builder
	b.WriteString("From: ")
	b.WriteString(formatFromHeader(from))
	b.WriteString("\r\n")
	b.WriteString("To: ")
	b.WriteString(stripCRLF(to))
	b.WriteString("\r\n")
	if cleanReply := stripCRLF(replyTo); cleanReply != "" {
		b.WriteString("Reply-To: ")
		b.WriteString(cleanReply)
		b.WriteString("\r\n")
	}
	b.WriteString("Subject: ")
	b.WriteString(stripCRLF(subject))
	b.WriteString("\r\n")
	b.WriteString("Date: ")
	b.WriteString(time.Now().UTC().Format(time.RFC1123Z))
	b.WriteString("\r\n")
	b.WriteString("Message-ID: ")
	b.WriteString(msgID)
	b.WriteString("\r\n")
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Content-Type: multipart/alternative; boundary=\"")
	b.WriteString(boundary)
	b.WriteString("\"\r\n\r\n")

	// Plain-text fallback (improves deliverability and accessibility).
	b.WriteString("--")
	b.WriteString(boundary)
	b.WriteString("\r\n")
	b.WriteString("Content-Type: text/plain; charset=\"UTF-8\"\r\n")
	b.WriteString("Content-Transfer-Encoding: quoted-printable\r\n\r\n")
	b.WriteString(encodeQuotedPrintable(textBody))
	b.WriteString("\r\n\r\n")

	// HTML body.
	b.WriteString("--")
	b.WriteString(boundary)
	b.WriteString("\r\n")
	b.WriteString("Content-Type: text/html; charset=\"UTF-8\"\r\n")
	b.WriteString("Content-Transfer-Encoding: quoted-printable\r\n\r\n")
	b.WriteString(encodeQuotedPrintable(htmlBody))
	b.WriteString("\r\n\r\n")

	b.WriteString("--")
	b.WriteString(boundary)
	b.WriteString("--\r\n")
	return []byte(b.String())
}

func formatFromHeader(from string) string {
	clean := stripCRLF(from)
	if strings.Contains(clean, "<") {
		return clean
	}
	return fmt.Sprintf("QODEX <%s>", clean)
}

// stripCRLF neutralizes SMTP header injection attempts.
func stripCRLF(s string) string {
	s = strings.ReplaceAll(s, "\r", "")
	s = strings.ReplaceAll(s, "\n", "")
	return strings.TrimSpace(s)
}

func wrapEmailLayout(preheader, content, footerNote, siteURL string) string {
	safePreheader := html.EscapeString(stripCRLF(preheader))
	cleanSite := sanitizeHTTPURL(siteURL)
	safeSite := html.EscapeString(cleanSite)
	displayHost := "qodex"
	if parsed, err := url.Parse(cleanSite); err == nil && parsed.Host != "" {
		displayHost = html.EscapeString(parsed.Host)
	}
	year := time.Now().UTC().Year()

	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>QODEX</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#101615;">
  <!-- Hidden inbox preview text -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">%s&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>

  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%" bgcolor="#f6f7f9" style="background-color:#f6f7f9;">
    <tr>
      <td align="center" style="padding:36px 16px 40px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%%" style="max-width:560px;">

          <!-- Brand Wordmark Header -->
          <tr>
            <td style="padding:0 4px 20px;">
              <a href="%s" target="_blank" style="text-decoration:none;color:#101615;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td width="28" height="28" align="center" valign="middle" bgcolor="#101615" style="width:28px;height:28px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;font-weight:700;line-height:28px;color:#E9E8E1;">Q</td>
                    <td style="padding-left:10px;">
                      <div style="font-size:15px;font-weight:700;letter-spacing:0.06em;line-height:1.1;color:#101615;">QODEX</div>
                      <div style="font-size:11px;line-height:1.2;color:#65766B;margin-top:2px;">%s</div>
                    </td>
                  </tr>
                </table>
              </a>
            </td>
          </tr>

          <!-- Main White Card -->
          <tr>
            <td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:32px 32px 28px;">
              %s
            </td>
          </tr>

          <!-- Quiet Legal / Trust Footer -->
          <tr>
            <td style="padding:20px 4px 0;font-size:12px;line-height:1.6;color:#6b7280;">
              <p style="margin:0 0 8px;">%s</p>
              <p style="margin:0;color:#9ca3af;">
                &copy; %d QODEX &nbsp;&middot;&nbsp; %s &nbsp;&middot;&nbsp; <a href="%s" target="_blank" style="color:#65766B;text-decoration:none;">%s</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`, safePreheader, safeSite, html.EscapeString(defaultTagline), content, footerNote, year, html.EscapeString(defaultTagline), safeSite, displayHost)
}


