package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"net/mail"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"aegisrun/internal/auth"
	"aegisrun/internal/db"
	"aegisrun/internal/mailer"
	"aegisrun/internal/models"
)

const ctxUserIDKey = "auth_user_id"

var oauthHTTPClient = &http.Client{Timeout: 10 * time.Second}

func isValidEmail(raw string) bool {
	s := strings.TrimSpace(raw)
	if len(s) < 5 || strings.ContainsAny(s, " \t\r\n") {
		return false
	}
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s {
		return false
	}
	at := strings.LastIndex(addr.Address, "@")
	return at > 0 && strings.Contains(addr.Address[at+1:], ".")
}

// UserStore defines PostgreSQL operations needed by auth and cross-device sync endpoints.
type UserStore interface {
	CreateUser(ctx context.Context, email, username, passwordHash string) (models.User, error)
	GetUserByEmailWithHash(ctx context.Context, email string) (models.User, string, error)
	GetUserByID(ctx context.Context, id string) (models.User, error)
	UpsertGitHubUser(ctx context.Context, githubID int64, email, username, avatarURL string) (models.User, bool, error)
	UpsertGoogleUser(ctx context.Context, googleID, email, username, avatarURL string) (models.User, bool, error)
	GetUserSync(ctx context.Context, userID string) (models.UserProblemSync, error)
	GetUserStats(ctx context.Context, userID string) (models.UserStats, error)
	SetUserStar(ctx context.Context, userID, problemID string, starred bool) error
	SetUserDraft(ctx context.Context, userID, problemID, language, code string) error
	ListUserSubmissions(ctx context.Context, userID, problemID string, limit int) ([]models.SubmissionRecord, error)
	ClearUserSubmissions(ctx context.Context, userID, problemID string) error
	SaveResetCode(ctx context.Context, email, codeHash string, expiresAt time.Time) error
	GetLatestResetCode(ctx context.Context, email string) (int, string, time.Time, error)
	ConsumeResetAndUpdatePassword(ctx context.Context, tokenID int, email, newPasswordHash string) error
}

// GitHubOAuthConfig holds optional GitHub OAuth app credentials.
type GitHubOAuthConfig struct {
	ClientID     string
	ClientSecret string
	CallbackURL  string
	FrontendURL  string
}

func (g GitHubOAuthConfig) Enabled() bool {
	return g.ClientID != "" && g.ClientSecret != ""
}

// GoogleOAuthConfig holds optional Google OAuth 2.0 credentials.
type GoogleOAuthConfig struct {
	ClientID     string
	ClientSecret string
	CallbackURL  string
	FrontendURL  string
}

func (g GoogleOAuthConfig) Enabled() bool {
	return g.ClientID != "" && g.ClientSecret != ""
}

// AuthHandler serves authentication, email, and user-sync endpoints.
type AuthHandler struct {
	store      UserStore
	jwtManager *auth.Manager
	github     GitHubOAuthConfig
	google     GoogleOAuthConfig
	mailer     *mailer.Mailer

	stateMu sync.Mutex
	states  map[string]time.Time
}

// SetMailer attaches an optional Gmail SMTP mailer to AuthHandler.
func (a *AuthHandler) SetMailer(m *mailer.Mailer) {
	a.mailer = m
}

// NewAuthHandler creates an AuthHandler (store may be nil when DATABASE_URL is unset).
func NewAuthHandler(store UserStore, jwtManager *auth.Manager, githubCfg GitHubOAuthConfig, googleCfg ...GoogleOAuthConfig) *AuthHandler {
	var gCfg GoogleOAuthConfig
	if len(googleCfg) > 0 {
		gCfg = googleCfg[0]
	}
	return &AuthHandler{
		store:      store,
		jwtManager: jwtManager,
		github:     githubCfg,
		google:     gCfg,
		states:     make(map[string]time.Time),
	}
}

func extractBearer(c *gin.Context) string {
	h := strings.TrimSpace(c.GetHeader("Authorization"))
	if h == "" {
		return ""
	}
	parts := strings.SplitN(h, " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}
	return strings.TrimSpace(parts[1])
}

// OptionalAuth attaches auth_user_id to Gin context when a valid Bearer JWT is supplied.
func (a *AuthHandler) OptionalAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		if a.jwtManager != nil {
			if token := extractBearer(c); token != "" {
				if claims, err := a.jwtManager.VerifyToken(token); err == nil {
					c.Set(ctxUserIDKey, claims.Subject)
				}
			}
		}
		c.Next()
	}
}

// RequireAuth rejects requests without a valid Bearer JWT.
func (a *AuthHandler) RequireAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		if a.store == nil || a.jwtManager == nil {
			c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": "database not configured"})
			return
		}
		token := extractBearer(c)
		if token == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
			return
		}
		claims, err := a.jwtManager.VerifyToken(token)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid or expired token"})
			return
		}
		c.Set(ctxUserIDKey, claims.Subject)
		c.Next()
	}
}

// Providers handles GET /api/auth/providers.
func (a *AuthHandler) Providers(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"database": a.store != nil,
		"github":   a.store != nil && a.github.Enabled(),
		"google":   a.store != nil && a.google.Enabled(),
		"email":    a.mailer != nil && a.mailer.Enabled(),
	})
}

type registerReq struct {
	Email    string `json:"email" binding:"required"`
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// Register handles POST /api/auth/register.
func (a *AuthHandler) Register(c *gin.Context) {
	if a.store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "database not configured (set DATABASE_URL)"})
		return
	}
	var req registerReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email, username, and password are required"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	username := strings.TrimSpace(req.Username)
	if !isValidEmail(email) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "please provide a valid email address"})
		return
	}
	if len(username) < 2 || len(username) > 32 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "username must be 2–32 characters"})
		return
	}
	if len(req.Password) < 6 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "password must be at least 6 characters"})
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to secure password"})
		return
	}
	user, err := a.store.CreateUser(c.Request.Context(), email, username, hash)
	if err != nil {
		if errors.Is(err, db.ErrDuplicateEmail) {
			c.JSON(http.StatusConflict, gin.H{"error": "an account with this email already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create account"})
		return
	}
	token, err := a.jwtManager.SignToken(user)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to sign token"})
		return
	}
	a.sendWelcomeAsync(user)
	c.JSON(http.StatusCreated, gin.H{"token": token, "user": user})
}

func (a *AuthHandler) sendWelcomeAsync(user models.User) {
	if a.mailer == nil || !a.mailer.Enabled() {
		return
	}
	email := strings.ToLower(strings.TrimSpace(user.Email))
	if email == "" || strings.HasSuffix(email, "@users.noreply.github.com") {
		return
	}
	appURL := a.frontendURL()
	mailer.SendAsync("welcome", func() error {
		return a.mailer.SendWelcome(email, user.Username, appURL)
	})
}

type loginReq struct {
	Email    string `json:"email" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// Login handles POST /api/auth/login.
func (a *AuthHandler) Login(c *gin.Context) {
	if a.store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "database not configured (set DATABASE_URL)"})
		return
	}
	var req loginReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email and password are required"})
		return
	}
	user, hash, err := a.store.GetUserByEmailWithHash(c.Request.Context(), req.Email)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
		return
	}
	if hash == "" || auth.CheckPassword(hash, req.Password) != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
		return
	}
	token, err := a.jwtManager.SignToken(user)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to sign token"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"token": token, "user": user})
}

// Me handles GET /api/auth/me.
func (a *AuthHandler) Me(c *gin.Context) {
	userID := c.GetString(ctxUserIDKey)
	user, err := a.store.GetUserByID(c.Request.Context(), userID)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "user not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": user})
}

// GitHubStart handles GET /api/auth/github.
func (a *AuthHandler) GitHubStart(c *gin.Context) {
	if a.store == nil || !a.github.Enabled() {
		c.JSON(http.StatusNotFound, gin.H{"error": "GitHub OAuth is not configured"})
		return
	}
	state, err := a.issueState()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to initialize oauth state"})
		return
	}

	params := url.Values{
		"client_id": {a.github.ClientID},
		"scope":     {"read:user user:email"},
		"state":     {state},
	}
	if a.github.CallbackURL != "" {
		params.Set("redirect_uri", a.github.CallbackURL)
	}
	c.Redirect(http.StatusFound, "https://github.com/login/oauth/authorize?"+params.Encode())
}

// GitHubCallback handles GET /api/auth/github/callback.
func (a *AuthHandler) GitHubCallback(c *gin.Context) {
	if a.store == nil || !a.github.Enabled() {
		c.JSON(http.StatusNotFound, gin.H{"error": "GitHub OAuth is not configured"})
		return
	}
	if oauthErr := strings.TrimSpace(c.Query("error")); oauthErr != "" {
		a.redirectWithError(c, "github sign-in cancelled")
		return
	}
	code := c.Query("code")
	if !a.consumeState(c.Query("state")) || code == "" {
		a.redirectWithError(c, "invalid oauth state")
		return
	}

	accessToken, err := a.exchangeGitHubCode(c.Request.Context(), code)
	if err != nil {
		a.redirectWithError(c, "github token exchange failed")
		return
	}
	ghUser, err := fetchGitHubProfile(c.Request.Context(), accessToken)
	if err != nil || ghUser.ID == 0 || strings.TrimSpace(ghUser.Login) == "" {
		a.redirectWithError(c, "failed to load github profile")
		return
	}
	user, created, err := a.store.UpsertGitHubUser(c.Request.Context(), ghUser.ID, ghUser.Email, ghUser.Login, ghUser.AvatarURL)
	if err != nil {
		a.redirectWithError(c, "failed to save user")
		return
	}
	token, err := a.jwtManager.SignToken(user)
	if err != nil {
		a.redirectWithError(c, "failed to sign token")
		return
	}
	if created {
		a.sendWelcomeAsync(user)
	}

	target := a.frontendURL()
	if target == "" {
		target = "/"
	} else {
		target += "/"
	}
	c.Redirect(http.StatusFound, target+"?token="+url.QueryEscape(token))
}

func (a *AuthHandler) frontendURL() string {
	if u := strings.TrimRight(strings.TrimSpace(a.github.FrontendURL), "/"); u != "" {
		return u
	}
	return strings.TrimRight(strings.TrimSpace(a.google.FrontendURL), "/")
}

func (a *AuthHandler) redirectWithError(c *gin.Context, msg string) {
	target := a.frontendURL()
	if target == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}
	c.Redirect(http.StatusFound, target+"/?auth_error="+url.QueryEscape(msg))
}

func (a *AuthHandler) issueState() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	state := hex.EncodeToString(raw)

	a.stateMu.Lock()
	now := time.Now()
	for k, exp := range a.states {
		if now.After(exp) {
			delete(a.states, k)
		}
	}
	a.states[state] = now.Add(10 * time.Minute)
	a.stateMu.Unlock()
	return state, nil
}

func (a *AuthHandler) consumeState(state string) bool {
	if state == "" {
		return false
	}
	a.stateMu.Lock()
	exp, valid := a.states[state]
	delete(a.states, state)
	a.stateMu.Unlock()
	return valid && time.Now().Before(exp)
}

// GoogleStart handles GET /api/auth/google.
func (a *AuthHandler) GoogleStart(c *gin.Context) {
	if a.store == nil || !a.google.Enabled() {
		c.JSON(http.StatusNotFound, gin.H{"error": "Google OAuth is not configured"})
		return
	}
	state, err := a.issueState()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to initialize oauth state"})
		return
	}
	params := url.Values{
		"client_id":     {a.google.ClientID},
		"redirect_uri":  {a.google.CallbackURL},
		"response_type": {"code"},
		"scope":         {"openid email profile"},
		"state":         {state},
		"prompt":        {"select_account"},
	}
	c.Redirect(http.StatusFound, "https://accounts.google.com/o/oauth2/v2/auth?"+params.Encode())
}

// GoogleCallback handles GET /api/auth/google/callback.
func (a *AuthHandler) GoogleCallback(c *gin.Context) {
	if a.store == nil || !a.google.Enabled() {
		c.JSON(http.StatusNotFound, gin.H{"error": "Google OAuth is not configured"})
		return
	}
	if oauthErr := strings.TrimSpace(c.Query("error")); oauthErr != "" {
		a.redirectWithError(c, "google sign-in cancelled")
		return
	}
	code := c.Query("code")
	if !a.consumeState(c.Query("state")) || code == "" {
		a.redirectWithError(c, "invalid google oauth state")
		return
	}

	accessToken, err := a.exchangeGoogleCode(c.Request.Context(), code)
	if err != nil {
		a.redirectWithError(c, "google token exchange failed")
		return
	}
	gUser, err := fetchGoogleProfile(c.Request.Context(), accessToken)
	if err != nil || gUser.Sub == "" || gUser.Email == "" {
		a.redirectWithError(c, "failed to load google profile")
		return
	}
	user, created, err := a.store.UpsertGoogleUser(c.Request.Context(), gUser.Sub, gUser.Email, gUser.Name, gUser.Picture)
	if err != nil {
		a.redirectWithError(c, "failed to save user")
		return
	}
	token, err := a.jwtManager.SignToken(user)
	if err != nil {
		a.redirectWithError(c, "failed to sign token")
		return
	}
	if created {
		a.sendWelcomeAsync(user)
	}

	target := strings.TrimRight(strings.TrimSpace(a.google.FrontendURL), "/")
	if target == "" {
		target = a.frontendURL()
	}
	if target == "" {
		target = "/"
	} else {
		target += "/"
	}
	c.Redirect(http.StatusFound, target+"?token="+url.QueryEscape(token))
}

func (a *AuthHandler) exchangeGoogleCode(ctx context.Context, code string) (string, error) {
	form := url.Values{
		"code":          {code},
		"client_id":     {a.google.ClientID},
		"client_secret": {a.google.ClientSecret},
		"redirect_uri":  {a.google.CallbackURL},
		"grant_type":    {"authorization_code"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://oauth2.googleapis.com/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := oauthHTTPClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("google token endpoint returned HTTP %d", resp.StatusCode)
	}
	var body struct {
		AccessToken string `json:"access_token"`
		Error       string `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return "", err
	}
	if body.AccessToken == "" {
		return "", fmt.Errorf("missing google access token: %s", body.Error)
	}
	return body.AccessToken, nil
}

type googleUserResp struct {
	Sub     string `json:"sub"`
	Email   string `json:"email"`
	Name    string `json:"name"`
	Picture string `json:"picture"`
}

func fetchGoogleProfile(ctx context.Context, accessToken string) (googleUserResp, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.googleapis.com/oauth2/v3/userinfo", nil)
	if err != nil {
		return googleUserResp{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := oauthHTTPClient.Do(req)
	if err != nil {
		return googleUserResp{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return googleUserResp{}, fmt.Errorf("google userinfo returned HTTP %d", resp.StatusCode)
	}
	var u googleUserResp
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return googleUserResp{}, err
	}
	return u, nil
}

func (a *AuthHandler) exchangeGitHubCode(ctx context.Context, code string) (string, error) {
	form := url.Values{
		"client_id":     {a.github.ClientID},
		"client_secret": {a.github.ClientSecret},
		"code":          {code},
	}
	if a.github.CallbackURL != "" {
		form.Set("redirect_uri", a.github.CallbackURL)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://github.com/login/oauth/access_token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")

	resp, err := oauthHTTPClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("github token endpoint returned HTTP %d", resp.StatusCode)
	}
	var body struct {
		AccessToken string `json:"access_token"`
		Error       string `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return "", err
	}
	if body.AccessToken == "" {
		return "", fmt.Errorf("missing access token: %s", body.Error)
	}
	return body.AccessToken, nil
}

type githubUserResp struct {
	ID        int64  `json:"id"`
	Login     string `json:"login"`
	Email     string `json:"email"`
	AvatarURL string `json:"avatar_url"`
}

func fetchGitHubProfile(ctx context.Context, accessToken string) (githubUserResp, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/user", nil)
	if err != nil {
		return githubUserResp{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "AegisRun/1.0")

	resp, err := oauthHTTPClient.Do(req)
	if err != nil {
		return githubUserResp{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return githubUserResp{}, fmt.Errorf("github user API returned HTTP %d", resp.StatusCode)
	}
	var u githubUserResp
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return githubUserResp{}, err
	}
	if u.Email == "" {
		if emailReq, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/user/emails", nil); err == nil {
			emailReq.Header.Set("Authorization", "Bearer "+accessToken)
			emailReq.Header.Set("Accept", "application/vnd.github+json")
			emailReq.Header.Set("User-Agent", "AegisRun/1.0")
			if eresp, err := oauthHTTPClient.Do(emailReq); err == nil {
				defer eresp.Body.Close()
				if eresp.StatusCode >= 200 && eresp.StatusCode < 300 {
					var emails []struct {
						Email    string `json:"email"`
						Primary  bool   `json:"primary"`
						Verified bool   `json:"verified"`
					}
					if json.NewDecoder(eresp.Body).Decode(&emails) == nil {
						for _, e := range emails {
							if e.Primary && e.Verified {
								u.Email = e.Email
								break
							}
						}
					}
				}
			}
		}
	}
	return u, nil
}

// --- Authenticated User Sync Handlers ---

// GetSync handles GET /api/user/state.
func (a *AuthHandler) GetSync(c *gin.Context) {
	syncState, err := a.store.GetUserSync(c.Request.Context(), c.GetString(ctxUserIDKey))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load synced state"})
		return
	}
	c.JSON(http.StatusOK, syncState)
}

// GetStats handles GET /api/user/stats.
func (a *AuthHandler) GetStats(c *gin.Context) {
	stats, err := a.store.GetUserStats(c.Request.Context(), c.GetString(ctxUserIDKey))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load user stats"})
		return
	}
	c.JSON(http.StatusOK, stats)
}

// SetStar handles PUT /api/user/star/:problem_id.
func (a *AuthHandler) SetStar(c *gin.Context) {
	var body struct {
		Starred bool `json:"starred"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid body"})
		return
	}
	problemID := strings.TrimSpace(c.Param("problem_id"))
	if problemID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "problem_id is required"})
		return
	}
	if err := a.store.SetUserStar(c.Request.Context(), c.GetString(ctxUserIDKey), problemID, body.Starred); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update bookmark"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"starred": body.Starred})
}

// SetDraft handles PUT /api/user/draft/:problem_id.
func (a *AuthHandler) SetDraft(c *gin.Context) {
	var body struct {
		Language string `json:"language" binding:"required"`
		Code     string `json:"code"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "language is required"})
		return
	}
	if len(body.Code) > 64*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "draft exceeds size limit"})
		return
	}
	problemID := strings.TrimSpace(c.Param("problem_id"))
	if problemID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "problem_id is required"})
		return
	}
	if err := a.store.SetUserDraft(c.Request.Context(), c.GetString(ctxUserIDKey), problemID, body.Language, body.Code); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save draft"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"saved": true})
}

// ListSubmissions handles GET /api/user/submissions.
func (a *AuthHandler) ListSubmissions(c *gin.Context) {
	problemID := strings.TrimSpace(c.Query("problem_id"))
	records, err := a.store.ListUserSubmissions(c.Request.Context(), c.GetString(ctxUserIDKey), problemID, 40)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load submissions"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"submissions": records})
}

// ClearSubmissions handles DELETE /api/user/submissions.
func (a *AuthHandler) ClearSubmissions(c *gin.Context) {
	problemID := strings.TrimSpace(c.Query("problem_id"))
	if err := a.store.ClearUserSubmissions(c.Request.Context(), c.GetString(ctxUserIDKey), problemID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to clear submissions"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"cleared": true})
}

// --- Password Reset & Contact Email Handlers ---

func generateSixDigitCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

// ForgotPassword handles POST /api/auth/forgot-password.
// Always returns 200 OK to prevent email enumeration attacks.
func (a *AuthHandler) ForgotPassword(c *gin.Context) {
	if a.store == nil || a.mailer == nil || !a.mailer.Enabled() {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "email reset is not configured"})
		return
	}
	var body struct {
		Email string `json:"email" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email is required"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if _, _, err := a.store.GetUserByEmailWithHash(c.Request.Context(), email); err == nil {
		code, err := generateSixDigitCode()
		if err != nil {
			log.Printf("[auth] forgot-password code gen failed: %v", err)
		} else if hash, err := auth.HashPassword(code); err != nil {
			log.Printf("[auth] forgot-password hash failed: %v", err)
		} else if err := a.store.SaveResetCode(c.Request.Context(), email, hash, time.Now().UTC().Add(15*time.Minute)); err != nil {
			log.Printf("[auth] forgot-password save failed: %v", err)
		} else {
			mailer.SendAsync("password_reset", func() error {
				return a.mailer.SendPasswordReset(email, code)
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{"message": "If an account exists for that email, a 6-digit reset code has been sent."})
}

// ResetPassword handles POST /api/auth/reset-password.
func (a *AuthHandler) ResetPassword(c *gin.Context) {
	if a.store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "database not configured"})
		return
	}
	var body struct {
		Email       string `json:"email" binding:"required"`
		Code        string `json:"code" binding:"required"`
		NewPassword string `json:"new_password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "email, code, and new_password are required"})
		return
	}
	code := strings.TrimSpace(body.Code)
	if len(code) != 6 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "reset code must be 6 digits"})
		return
	}
	if len(body.NewPassword) < 6 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "new password must be at least 6 characters"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	tokenID, codeHash, expiresAt, err := a.store.GetLatestResetCode(c.Request.Context(), email)
	if err != nil || time.Now().UTC().After(expiresAt) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid or expired reset code"})
		return
	}
	if auth.CheckPassword(codeHash, code) != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid reset code"})
		return
	}
	newHash, err := auth.HashPassword(body.NewPassword)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to secure password"})
		return
	}
	if err := a.store.ConsumeResetAndUpdatePassword(c.Request.Context(), tokenID, email, newHash); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to reset password"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Password updated successfully. You can now sign in."})
}

// Contact handles POST /api/contact and forwards user feedback to SUPPORT_TO_EMAIL via Gmail SMTP.
func (a *AuthHandler) Contact(c *gin.Context) {
	if a.mailer == nil || !a.mailer.Enabled() {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "email service is not configured"})
		return
	}
	var body struct {
		Name    string `json:"name" binding:"required"`
		Email   string `json:"email" binding:"required"`
		Subject string `json:"subject"`
		Message string `json:"message" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name, email, and message are required"})
		return
	}
	name := strings.TrimSpace(body.Name)
	email := strings.TrimSpace(body.Email)
	subject := strings.TrimSpace(body.Subject)
	message := strings.TrimSpace(body.Message)
	if name == "" || !isValidEmail(email) || len(message) < 5 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "please provide a valid name, email, and message"})
		return
	}
	if len(message) > 5000 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "message is too long (max 5000 characters)"})
		return
	}
	if err := a.mailer.SendContactMessage(name, email, subject, message); err != nil {
		log.Printf("[auth] contact email delivery failed: %v", err)
		c.JSON(http.StatusBadGateway, gin.H{"error": "failed to deliver email"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"sent": true, "message": "Message sent! We'll get back to you soon."})
}

