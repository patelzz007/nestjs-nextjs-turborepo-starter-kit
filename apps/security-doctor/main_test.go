package main

import (
	"bytes"
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"security-doctor/internal/checks"
	"security-doctor/internal/report"
)

const committedManifest = "../api/prisma/rls/manifest.json"

var errFake = errors.New("fake failure")

// fakeDatabase is a healthy database, or one failing the named read.
type fakeDatabase struct {
	failing  string
	visible  int64
	policies []checks.Policy
	indexed  []string
}

func (f fakeDatabase) fail(name string) error {
	if f.failing == name {
		return errFake
	}
	return nil
}

func (f fakeDatabase) Memberships(context.Context, []string) ([]checks.Membership, error) {
	return nil, f.fail("catalog")
}

func (fakeDatabase) TableOwners(context.Context, []string) ([]checks.TableOwner, error) {
	return nil, nil
}

func (fakeDatabase) Grants(context.Context, []string) ([]checks.Grant, error) {
	return nil, nil
}

func (f fakeDatabase) Policies(context.Context, []string) ([]checks.Policy, error) {
	return f.policies, nil
}

func (f fakeDatabase) TablesWithLeadingIndex(context.Context, []string, string) ([]string, error) {
	return f.indexed, nil
}

func (fakeDatabase) Login(context.Context, string) (checks.LoginRole, error) {
	return checks.LoginRole{}, nil
}

func (fakeDatabase) TenantsWithRows(context.Context, string, string) ([]string, error) {
	return []string{"a", "b"}, nil
}

func (fakeDatabase) CountRows(context.Context, string, string, string) (int64, error) {
	return 1, nil
}

func (f fakeDatabase) CountVisible(context.Context, string, string, string, string, string) (int64, error) {
	return f.visible, f.fail("probe")
}

func (fakeDatabase) TenantSettingAfter(context.Context, bool) (string, error) {
	return "", nil
}

func connectTo(db fakeDatabase) connector {
	return func(context.Context, string) (database, func(), error) {
		return db, func() {}, nil
	}
}

func env(values map[string]string) func(string) string {
	return func(name string) string { return values[name] }
}

var withURL = env(map[string]string{"DATABASE_URL": "postgres://doctor@db/app"})

type outcome struct {
	code   int
	stdout string
	stderr string
}

func runWith(args []string, getenv func(string) string, connect connector) outcome {
	var stdout, stderr bytes.Buffer
	code := run(context.Background(), args, getenv, &stdout, &stderr, connect)
	return outcome{code: code, stdout: stdout.String(), stderr: stderr.String()}
}

func TestUsageErrorsExitTwo(t *testing.T) {
	cases := map[string]struct {
		args   []string
		getenv func(string) string
		want   string
	}{
		"unknown flag":      {[]string{"--nope"}, withURL, "parse flags"},
		"extra argument":    {[]string{"extra"}, withURL, `unexpected argument "extra"`},
		"one tenant":        {[]string{"--active", "--tenant-a", "a"}, withURL, "go together"},
		"tenants, inactive": {[]string{"--tenant-a", "a", "--tenant-b", "b"}, withURL, "need --active"},
		"no DATABASE_URL":   {[]string{"--manifest", committedManifest}, env(nil), "DATABASE_URL is not set"},
		"missing manifest":  {[]string{"--manifest", filepath.Join(t.TempDir(), "none.json")}, withURL, "open manifest"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			got := runWith(tc.args, tc.getenv, connectTo(fakeDatabase{}))
			if got.code != report.ExitUsage || !strings.Contains(got.stderr, tc.want) {
				t.Fatalf("run = %+v, want exit 2 and %q", got, tc.want)
			}
		})
	}
}

func TestConnectionAndReadFailuresExitTwo(t *testing.T) {
	refused := func(context.Context, string) (database, func(), error) { return nil, nil, errFake }
	for name, got := range map[string]outcome{
		"connect": runWith([]string{"--manifest", committedManifest}, withURL, refused),
		"catalog": runWith([]string{"--manifest", committedManifest}, withURL, connectTo(fakeDatabase{failing: "catalog"})),
		"probe":   runWith([]string{"--manifest", committedManifest, "--active"}, withURL, connectTo(fakeDatabase{failing: "probe"})),
	} {
		if got.code != report.ExitUsage || !strings.Contains(got.stderr, "fake failure") {
			t.Errorf("%s: run = %+v", name, got)
		}
	}
}

func TestAFindingExitsOneAndNamesIt(t *testing.T) {
	// The fake has no boundary policy and no index: B.4 and B.5 report every tenant table.
	got := runWith([]string{"--manifest", committedManifest}, withURL, connectTo(fakeDatabase{}))
	if got.code != report.ExitFindings || !strings.Contains(got.stdout, "[B.4]") || !strings.Contains(got.stdout, "[B.5]") {
		t.Fatalf("run = %+v", got)
	}
}

func TestJSONAndTheActiveProbe(t *testing.T) {
	got := runWith([]string{"--manifest", committedManifest, "--active", "--tenant-a", "a", "--tenant-b", "b", "--json"}, withURL, connectTo(fakeDatabase{visible: 1}))
	if got.code != report.ExitFindings || !strings.Contains(got.stdout, `"check": "B.7"`) || !strings.HasPrefix(got.stdout, "{") {
		t.Fatalf("run = %+v", got)
	}
}

func TestProductionTurnsAnInconclusiveProbeIntoAWarningOnly(t *testing.T) {
	strict := runWith([]string{"--manifest", committedManifest, "--active"}, withURL, connectTo(fakeDatabase{}))
	lenient := runWith([]string{"--manifest", committedManifest, "--active", "--production"}, withURL, connectTo(fakeDatabase{}))
	if strict.code != report.ExitFindings || lenient.code != report.ExitFindings {
		t.Fatalf("both still fail on B.4/B.5: strict %d, lenient %d", strict.code, lenient.code)
	}
}

func TestAWriteFailureExitsTwo(t *testing.T) {
	var stderr bytes.Buffer
	code := write(failingWriter{}, &stderr, nil, options{})
	if code != report.ExitUsage || !strings.Contains(stderr.String(), "write report") {
		t.Fatalf("write = %d, %q", code, stderr.String())
	}
}

func TestWithoutPrismaParametersDropsOnlySchema(t *testing.T) {
	got, err := withoutPrismaParameters("postgresql://doctor:secret@db:5432/app?schema=public&sslmode=require")
	if err != nil || got != "postgresql://doctor:secret@db:5432/app?sslmode=require" {
		t.Fatalf("withoutPrismaParameters = %q, %v", got, err)
	}
	if _, err := withoutPrismaParameters("postgres://bad host/%zz"); err == nil {
		t.Fatal("an invalid URL was accepted")
	}
}

func TestConnectPostgresRefusesAnInvalidURL(t *testing.T) {
	if _, _, err := connectPostgres(context.Background(), "postgres://bad host/%zz"); err == nil || !strings.Contains(err.Error(), "not a URL") {
		t.Fatalf("connectPostgres error = %v", err)
	}
}

// failingWriter fails every write.
type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) {
	return 0, errFake
}
