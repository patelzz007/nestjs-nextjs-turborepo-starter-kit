//go:build integration

// Package dbtest opens the integration tests' database: a throwaway copy with the API's migrations and security
// applied (ci:local's, or the e2e worker's). It never points at a developer's database by itself: the URL comes
// only from SECURITY_DOCTOR_TEST_DATABASE_URL.
package dbtest

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
)

// URLVariable names the integration tests' database.
const URLVariable = "SECURITY_DOCTOR_TEST_DATABASE_URL"

// Connect opens a connection for t, closed when t ends. It fails t, never skips it, when the database is not
// given: the integration tests run only when asked for, and then they must run.
func Connect(t *testing.T) *pgx.Conn {
	t.Helper()
	url := os.Getenv(URLVariable)
	if url == "" {
		t.Fatalf("%s is not set: run the integration tests against a throwaway database (pnpm --filter @workspace/security-doctor test:integration)", URLVariable)
	}
	conn, err := pgx.Connect(context.Background(), url)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.Background()) })
	return conn
}

// InRolledBackTransaction runs work inside a transaction on conn and always rolls it back, so every breakage a
// test makes (a grant, a dropped policy, a new role) disappears with it.
func InRolledBackTransaction(t *testing.T, conn *pgx.Conn, work func()) {
	t.Helper()
	tx, err := conn.Begin(context.Background())
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	work()
}

// Exec runs one statement or fails t.
func Exec(t *testing.T, conn *pgx.Conn, statement string) {
	t.Helper()
	if _, err := conn.Exec(context.Background(), statement); err != nil {
		t.Fatalf("%s: %v", statement, err)
	}
}
