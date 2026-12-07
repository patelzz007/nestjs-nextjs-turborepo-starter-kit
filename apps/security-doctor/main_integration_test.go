//go:build integration

package main

import (
	"bytes"
	"context"
	"errors"
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"security-doctor/internal/dbtest"
	"security-doctor/internal/report"
)

// runMain builds the real command (with coverage when the tests collect it) and runs it: main() ends in os.Exit,
// which only a built binary's coverage survives.
func runMain(t *testing.T, args ...string) (int, string) {
	t.Helper()
	binary := filepath.Join(t.TempDir(), "security-doctor")
	build := []string{"build", "-o", binary}
	coverDir := ""
	if flagged := flag.Lookup("test.gocoverdir"); flagged != nil {
		coverDir = flagged.Value.String()
	}
	if coverDir != "" {
		build = append(build, "-cover", "-coverpkg=security-doctor/...")
	}
	if output, err := exec.Command("go", append(build, ".")...).CombinedOutput(); err != nil {
		t.Fatalf("build the doctor: %v\n%s", err, output)
	}
	command := exec.Command(binary, args...)
	command.Env = append(os.Environ(), "DATABASE_URL="+os.Getenv(dbtest.URLVariable), "GOCOVERDIR="+coverDir)
	var output bytes.Buffer
	command.Stdout = &output
	command.Stderr = &output
	err := command.Run()
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		return exitErr.ExitCode(), output.String()
	}
	if err != nil {
		t.Fatalf("run the doctor: %v", err)
	}
	return 0, output.String()
}

func TestTheCommandOnAHealthyDatabase(t *testing.T) {
	dbtest.Connect(t)
	code, output := runMain(t, "--manifest", committedManifest)
	if code != report.ExitHealthy || !strings.Contains(output, "Tenant isolation holds") {
		t.Fatalf("doctor = %d\n%s", code, output)
	}
}

func TestTheCommandRefusesAnUnreachableDatabase(t *testing.T) {
	var stdout, stderr bytes.Buffer
	code := run(context.Background(), []string{"--manifest", committedManifest}, env(map[string]string{"DATABASE_URL": "postgres://nobody@127.0.0.1:1/none?connect_timeout=1"}), &stdout, &stderr, connectPostgres)
	if code != report.ExitUsage || !strings.Contains(stderr.String(), "connect") {
		t.Fatalf("run = %d, %q", code, stderr.String())
	}
}

func TestConnectPostgresReadsTheCatalogue(t *testing.T) {
	db, closeDB, err := connectPostgres(context.Background(), os.Getenv(dbtest.URLVariable))
	if err != nil {
		t.Fatalf("connectPostgres: %v", err)
	}
	defer closeDB()
	if _, err := db.Login(context.Background(), "app_pooled_login"); err != nil {
		t.Fatalf("Login: %v", err)
	}
}
