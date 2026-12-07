// Command security-doctor checks that a deployed PostgreSQL database enforces tenant isolation as
// apps/api/prisma/security declares it (tenant isolation plan, part B). It reads prisma/rls/manifest.json, connects
// with DATABASE_URL, and only ever reads.
//
//	security-doctor [--manifest path] [--active [--tenant-a id --tenant-b id]] [--production] [--json]
//
// Exit codes: 0 healthy, 1 a finding (or an inconclusive probe outside --production), 2 usage or connection error.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	neturl "net/url"
	"os"

	"github.com/jackc/pgx/v5"

	"security-doctor/internal/catalog"
	"security-doctor/internal/checks"
	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
	"security-doctor/internal/pgprobe"
	"security-doctor/internal/probe"
	"security-doctor/internal/report"
)

// defaultManifest is the manifest's path from this module's folder (apps/security-doctor).
const defaultManifest = "../api/prisma/rls/manifest.json"

// database is everything the doctor reads.
type database interface {
	checks.Catalog
	probe.Database
}

// connector opens a database for a connection string and returns how to close it.
type connector func(ctx context.Context, url string) (database, func(), error)

type options struct {
	manifestPath string
	active       bool
	production   bool
	asJSON       bool
	tenants      probe.Options
}

type postgres struct {
	*catalog.Reader
	*pgprobe.Store
}

// withoutPrismaParameters drops `schema`, the Prisma-only query parameter the API's DATABASE_URL carries
// (`?schema=public`): pgx would send it to PostgreSQL as a run-time setting, which refuses it. The doctor names the
// public schema in every query itself.
func withoutPrismaParameters(raw string) (string, error) {
	parsed, err := neturl.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("DATABASE_URL is not a URL: %w", err)
	}
	query := parsed.Query()
	query.Del("schema")
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func connectPostgres(ctx context.Context, raw string) (database, func(), error) {
	url, err := withoutPrismaParameters(raw)
	if err != nil {
		return nil, nil, err
	}
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		return nil, nil, fmt.Errorf("connect: %w", err)
	}
	closeConn := func() { _ = conn.Close(context.Background()) }
	return postgres{Reader: catalog.New(conn), Store: pgprobe.NewStore(conn)}, closeConn, nil
}

func parseOptions(args []string, stderr io.Writer) (options, error) {
	flags := flag.NewFlagSet("security-doctor", flag.ContinueOnError)
	flags.SetOutput(stderr)
	var parsed options
	flags.StringVar(&parsed.manifestPath, "manifest", defaultManifest, "path to prisma/rls/manifest.json")
	flags.BoolVar(&parsed.active, "active", false, "also run the two-tenant probe through the runtime role (B.7)")
	flags.BoolVar(&parsed.production, "production", false, "treat an inconclusive probe as a warning, not a failure")
	flags.BoolVar(&parsed.asJSON, "json", false, "write the result as JSON")
	flags.StringVar(&parsed.tenants.TenantA, "tenant-a", "", "the probe's first tenant (default: the two tenants with the most rows, per table)")
	flags.StringVar(&parsed.tenants.TenantB, "tenant-b", "", "the probe's second tenant")
	if err := flags.Parse(args); err != nil {
		return options{}, fmt.Errorf("parse flags: %w", err)
	}
	if flags.NArg() > 0 {
		return options{}, fmt.Errorf("unexpected argument %q", flags.Arg(0))
	}
	if (parsed.tenants.TenantA == "") != (parsed.tenants.TenantB == "") {
		return options{}, errors.New("--tenant-a and --tenant-b go together")
	}
	if parsed.tenants.TenantA != "" && !parsed.active {
		return options{}, errors.New("--tenant-a and --tenant-b need --active")
	}
	return parsed, nil
}

// run is the whole program; main only supplies the real environment and exits with its code.
func run(ctx context.Context, args []string, getenv func(string) string, stdout, stderr io.Writer, connect connector) int {
	parsed, err := parseOptions(args, stderr)
	if err != nil {
		return usage(stderr, err)
	}
	url := getenv("DATABASE_URL")
	if url == "" {
		return usage(stderr, errors.New("DATABASE_URL is not set (credentials come only from it, never a flag)"))
	}
	declared, err := manifest.Load(parsed.manifestPath)
	if err != nil {
		return usage(stderr, err)
	}
	db, closeDB, err := connect(ctx, url)
	if err != nil {
		return usage(stderr, err)
	}
	defer closeDB()
	findings, err := checks.Run(ctx, db, declared)
	if err != nil {
		return usage(stderr, err)
	}
	if parsed.active {
		probed, probeErr := probe.Run(ctx, db, declared, parsed.tenants)
		if probeErr != nil {
			return usage(stderr, probeErr)
		}
		findings = append(findings, probed...)
	}
	return write(stdout, stderr, findings, parsed)
}

func write(stdout, stderr io.Writer, findings []finding.Finding, parsed options) int {
	result := report.Summarise(findings, !parsed.production)
	writeReport := report.WriteText
	if parsed.asJSON {
		writeReport = report.WriteJSON
	}
	if err := writeReport(stdout, result); err != nil {
		return usage(stderr, err)
	}
	return report.ExitCode(result)
}

func usage(stderr io.Writer, err error) int {
	_, _ = fmt.Fprintf(stderr, "security-doctor: %v\n", err)
	return report.ExitUsage
}

func main() {
	os.Exit(run(context.Background(), os.Args[1:], os.Getenv, os.Stdout, os.Stderr, connectPostgres))
}
