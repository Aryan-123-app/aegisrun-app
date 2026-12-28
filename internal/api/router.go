package api

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// NewRouter constructs the Gin HTTP engine with CORS, REST routes, auth routes, and WebSockets.
// authHandler may be nil in unit tests that do not exercise auth endpoints.
func NewRouter(q JobQueue, catalog ProblemCatalog, allowedOrigins []string, authHandler ...*AuthHandler) *gin.Engine {
	router := gin.New()
	router.Use(gin.Logger(), gin.Recovery(), corsMiddleware(allowedOrigins))

	handler := NewHandler(q, catalog)
	wsHub := NewWebSocketHub(q, allowedOrigins)

	var ah *AuthHandler
	if len(authHandler) > 0 {
		ah = authHandler[0]
	}

	apiGroup := router.Group("/api")
	{
		apiGroup.GET("/health", handler.Health)
		apiGroup.GET("/problems", handler.ListProblems)
		apiGroup.GET("/problems/:id", handler.GetProblem)

		if ah != nil {
			apiGroup.POST("/submit", ah.OptionalAuth(), handler.Submit)
		} else {
			apiGroup.POST("/submit", handler.Submit)
		}

		apiGroup.GET("/submissions/:job_id", handler.GetSubmission)

		if ah != nil {
			apiGroup.POST("/contact", ah.Contact)

			authGroup := apiGroup.Group("/auth")
			{
				authGroup.GET("/providers", ah.Providers)
				authGroup.POST("/register", ah.Register)
				authGroup.POST("/login", ah.Login)
				authGroup.POST("/forgot-password", ah.ForgotPassword)
				authGroup.POST("/reset-password", ah.ResetPassword)
				authGroup.GET("/me", ah.RequireAuth(), ah.Me)
				authGroup.GET("/github", ah.GitHubStart)
				authGroup.GET("/github/callback", ah.GitHubCallback)
				authGroup.GET("/google", ah.GoogleStart)
				authGroup.GET("/google/callback", ah.GoogleCallback)
			}

			userGroup := apiGroup.Group("/user", ah.RequireAuth())
			{
				userGroup.GET("/state", ah.GetSync)
				userGroup.GET("/stats", ah.GetStats)
				userGroup.PUT("/star/:problem_id", ah.SetStar)
				userGroup.PUT("/draft/:problem_id", ah.SetDraft)
				userGroup.GET("/submissions", ah.ListSubmissions)
				userGroup.DELETE("/submissions", ah.ClearSubmissions)
			}
		}
	}

	router.GET("/ws", wsHub.ServeWS)
	return router
}

func corsMiddleware(allowedOrigins []string) gin.HandlerFunc {
	allowAll := false
	allowed := make(map[string]struct{}, len(allowedOrigins))
	for _, o := range allowedOrigins {
		trimmed := strings.TrimSpace(o)
		if trimmed == "*" {
			allowAll = true
			break
		}
		if trimmed != "" {
			allowed[trimmed] = struct{}{}
		}
	}

	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin != "" {
			if allowAll {
				c.Header("Access-Control-Allow-Origin", "*")
			} else if _, ok := allowed[origin]; ok {
				c.Header("Access-Control-Allow-Origin", origin)
				c.Header("Vary", "Origin")
			}
			c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		}
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}
