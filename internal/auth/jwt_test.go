package auth

import (
	"testing"

	"aegisrun/internal/models"
)

func TestJWTAndPasswordHelpers(t *testing.T) {
	hash, err := HashPassword("supersecret123")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if err := CheckPassword(hash, "supersecret123"); err != nil {
		t.Errorf("CheckPassword valid failed: %v", err)
	}
	if err := CheckPassword(hash, "wrongpassword"); err == nil {
		t.Error("CheckPassword should reject wrong password")
	}

	mgr := NewManager("test-secret-key-32-bytes-minimum")
	user := models.User{
		ID:       "11111111-1111-1111-1111-111111111111",
		Email:    "dev@aegisrun.dev",
		Username: "devuser",
	}
	tok, err := mgr.SignToken(user)
	if err != nil {
		t.Fatalf("SignToken: %v", err)
	}
	claims, err := mgr.VerifyToken(tok)
	if err != nil {
		t.Fatalf("VerifyToken: %v", err)
	}
	if claims.Subject != user.ID || claims.Username != user.Username || claims.Email != user.Email {
		t.Errorf("unexpected claims: %+v", claims)
	}
	if _, err := NewManager("other-secret").VerifyToken(tok); err == nil {
		t.Error("expected verification with wrong secret to fail")
	}
}

