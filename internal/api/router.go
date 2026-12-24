package api

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"aegisrun/internal/problems"
)

// NewRouter constructs the Gin HTTP engine with CORS, REST routes, and the WebSocket endpoint.
func NewRouter(q JobQueue, catalog *problems.Catalog, allowedOrigins []string) *gin.Engine {
	router := gin.New()
	router.Use(gin.Logger(), gin.Recovery(), corsMiddleware(allowedOrigins))

	handler := NewHandler(q, catalog)
	wsHub := NewWebSocketHub(q, allowedOrigins)

	apiGroup := router.Group("/api")
	{
		apiGroup.GET("/health", handler.Health)
		apiGroup.GET("/problems", handler.ListProblems)
		apiGroup.GET("/problems/:id", handler.GetProblem)
		apiGroup.POST("/submit", handler.Submit)
		apiGroup.GET("/submissions/:job_id", handler.GetSubmission)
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
			c.Header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		}
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

