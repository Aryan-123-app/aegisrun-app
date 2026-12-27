package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"aegisrun/internal/auth"
	"aegisrun/internal/db"
	"aegisrun/internal/models"
)

const ctxUserIDKey = "auth_user_id"

// UserStore defines PostgreSQL operations needed by auth and cross-device sync endpoints.
type UserStore interface {
	CreateUser(ctx context.Context, email, username, passwordHash string) (models.User, error)
	GetUserByEmailWithHash(ctx context.Context, email string) (models.User, string, error)
	GetUserByID(ctx context.Context, id string) (models.User, error)
	UpsertGitHubUser(ctx context.Context, githubID int64, email, username, avatarURL string) (models.User, error)
	UpsertGoogleUser(ctx context.Context, googleID, email, username, avatarURL string) (models.User, error)
	GetUserSync(ctx context.Context, userID string) (models.UserProblemSync, error)
	SetUserStar(ctx context.Context, userID, problemID string, starred bool) error
	SetUserDraft(ctx context.Context, userID, problemID, language, code string) error
	ListUserSubmissions(ctx context.Context, userID, problemID string, limit int) ([]models.SubmissionRecord, error)
	ClearUserSubmissions(ctx context.Context, userID, problemID string) error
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

// AuthHandler serves authentication and user-sync endpoints.
type AuthHandler struct {
	store      UserStore
	jwtManager *auth.Manager
	github     GitHubOAuthConfig
	google     GoogleOAuthConfig

	stateMu sync.Mutex
	states  map[string]time.Time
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
		if a.store == nil {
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
	if !strings.Contains(email, "@") || len(email) < 5 {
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
	c.JSON(http.StatusCreated, gin.H{"token": token, "user": user})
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
	raw := make([]byte, 16)
	_, _ = rand.Read(raw)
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
	state := c.Query("state")
	code := c.Query("code")
	a.stateMu.Lock()
	exp, valid := a.states[state]
	delete(a.states, state)
	a.stateMu.Unlock()
	if !valid || time.Now().After(exp) || code == "" {
		a.redirectWithError(c, "invalid oauth state")
		return
	}

	accessToken, err := a.exchangeGitHubCode(c.Request.Context(), code)
	if err != nil {
		a.redirectWithError(c, "github token exchange failed")
		return
	}
	ghUser, err := fetchGitHubProfile(c.Request.Context(), accessToken)
	if err != nil {
		a.redirectWithError(c, "failed to load github profile")
		return
	}
	user, err := a.store.UpsertGitHubUser(c.Request.Context(), ghUser.ID, ghUser.Email, ghUser.Login, ghUser.AvatarURL)
	if err != nil {
		a.redirectWithError(c, "failed to save user")
		return
	}
	token, err := a.jwtManager.SignToken(user)
	if err != nil {
		a.redirectWithError(c, "failed to sign token")
		return
	}

	target := strings.TrimRight(a.github.FrontendURL, "/")
	if target == "" {
		target = "/"
	}
	c.Redirect(http.StatusFound, target+"/?token="+url.QueryEscape(token))
}

func (a *AuthHandler) redirectWithError(c *gin.Context, msg string) {
	target := strings.TrimRight(a.github.FrontendURL, "/")
	if target == "" {
		target = strings.TrimRight(a.google.FrontendURL, "/")
	}
	if target == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}
	c.Redirect(http.StatusFound, target+"/?auth_error="+url.QueryEscape(msg))
}

func (a *AuthHandler) issueState() string {
	raw := make([]byte, 16)
	_, _ = rand.Read(raw)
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
	return state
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
	state := a.issueState()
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
	user, err := a.store.UpsertGoogleUser(c.Request.Context(), gUser.Sub, gUser.Email, gUser.Name, gUser.Picture)
	if err != nil {
		a.redirectWithError(c, "failed to save user")
		return
	}
	token, err := a.jwtManager.SignToken(user)
	if err != nil {
		a.redirectWithError(c, "failed to sign token")
		return
	}

	target := strings.TrimRight(a.google.FrontendURL, "/")
	if target == "" {
		target = strings.TrimRight(a.github.FrontendURL, "/")
	}
	if target == "" {
		target = "/"
	}
	c.Redirect(http.StatusFound, target+"/?token="+url.QueryEscape(token))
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

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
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
	client := &http.Client{Timeout: 10 * time.Second}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.googleapis.com/oauth2/v3/userinfo", nil)
	if err != nil {
		return googleUserResp{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := client.Do(req)
	if err != nil {
		return googleUserResp{}, err
	}
	defer resp.Body.Close()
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

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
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
	client := &http.Client{Timeout: 10 * time.Second}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/user", nil)
	if err != nil {
		return githubUserResp{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "AegisRun/1.0")

	resp, err := client.Do(req)
	if err != nil {
		return githubUserResp{}, err
	}
	defer resp.Body.Close()
	var u githubUserResp
	if err := json.NewDecoder(resp.Body).Decode(&u); err != nil {
		return githubUserResp{}, err
	}
	if u.Email == "" {
		if emailReq, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/user/emails", nil); err == nil {
			emailReq.Header.Set("Authorization", "Bearer "+accessToken)
			emailReq.Header.Set("Accept", "application/vnd.github+json")
			emailReq.Header.Set("User-Agent", "AegisRun/1.0")
			if eresp, err := client.Do(emailReq); err == nil {
				defer eresp.Body.Close()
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

