package probe

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

var errDatabase = errors.New("database failed")

// fakeDatabase answers per tenant, or fails the named call.
type fakeDatabase struct {
	failing     string
	tenants     []string
	rows        map[string]int64
	visible     int64
	settingLeft map[bool]string
	boundTo     []string
}

func (f *fakeDatabase) fail(name string) error {
	if f.failing == name {
		return errDatabase
	}
	return nil
}

func (f *fakeDatabase) TenantsWithRows(context.Context, string, string) ([]string, error) {
	return f.tenants, f.fail("tenants")
}

func (f *fakeDatabase) CountRows(_ context.Context, _, _, tenant string) (int64, error) {
	return f.rows[tenant], f.fail("rows")
}

func (f *fakeDatabase) CountVisible(_ context.Context, _, boundTenant, _, _, _ string) (int64, error) {
	f.boundTo = append(f.boundTo, boundTenant)
	return f.visible, f.fail("visible")
}

func (f *fakeDatabase) TenantSettingAfter(_ context.Context, commit bool) (string, error) {
	return f.settingLeft[commit], f.fail("setting")
}

func oneTable() manifest.Manifest {
	return manifest.Manifest{
		RuntimeRole:  "app_runtime",
		TenantTables: []manifest.TenantTable{{Table: "Reward", Column: "tenantId"}},
	}
}

func lines(findings []finding.Finding) []string {
	out := make([]string, 0, len(findings))
	for _, found := range findings {
		out = append(out, string(found.Severity)+" "+found.Subject+" "+found.Problem)
	}
	return out
}

func TestRunPassesWhenTheBoundRoleSeesNoneOfTheOtherTenant(t *testing.T) {
	db := &fakeDatabase{rows: map[string]int64{"b": 3}}
	got, err := Run(context.Background(), db, oneTable(), Options{TenantA: "a", TenantB: "b"})
	if err != nil || len(got) != 0 {
		t.Fatalf("Run = %q, %v", lines(got), err)
	}
	if !slices.Equal(db.boundTo, []string{"a"}) {
		t.Fatalf("bound to %v, want tenant a", db.boundTo)
	}
}

func TestRunFailsWhenTheBoundRoleSeesAnotherTenantsRows(t *testing.T) {
	db := &fakeDatabase{rows: map[string]int64{"b": 3}, visible: 2}
	got, err := Run(context.Background(), db, oneTable(), Options{TenantA: "a", TenantB: "b"})
	want := []string{"fail table Reward bound to one tenant, app_runtime sees 2 of another tenant's 3 row(s)"}
	if err != nil || !slices.Equal(lines(got), want) {
		t.Fatalf("Run = %q, %v", lines(got), err)
	}
}

func TestRunPicksTheTwoTenantsWithRowsWhenNoneAreGiven(t *testing.T) {
	db := &fakeDatabase{tenants: []string{"busy", "quiet"}, rows: map[string]int64{"quiet": 1}}
	if got, err := Run(context.Background(), db, oneTable(), Options{}); err != nil || len(got) != 0 {
		t.Fatalf("Run = %q, %v", lines(got), err)
	}
	if !slices.Equal(db.boundTo, []string{"busy"}) {
		t.Fatalf("bound to %v, want the busiest tenant", db.boundTo)
	}
}

func TestRunIsInconclusiveWithNothingToCompare(t *testing.T) {
	fewTenants := &fakeDatabase{tenants: []string{"only"}}
	got, err := Run(context.Background(), fewTenants, oneTable(), Options{})
	if err != nil || !slices.Equal(lines(got), []string{"inconclusive table Reward fewer than two tenants have rows, so nothing could be compared"}) {
		t.Fatalf("Run = %q, %v", lines(got), err)
	}
	noRowsOfB := &fakeDatabase{}
	got, err = Run(context.Background(), noRowsOfB, oneTable(), Options{TenantA: "a", TenantB: "b"})
	if err != nil || !slices.Equal(lines(got), []string{"inconclusive table Reward tenant B has no row, so nothing could be compared"}) {
		t.Fatalf("Run = %q, %v", lines(got), err)
	}
}

func TestRunFailsWhenATenantSettingSurvivesTheTransaction(t *testing.T) {
	db := &fakeDatabase{rows: map[string]int64{"b": 1}, settingLeft: map[bool]string{true: "x", false: "y"}}
	got, err := Run(context.Background(), db, oneTable(), Options{TenantA: "a", TenantB: "b"})
	if err != nil || len(got) != 2 || !strings.Contains(got[0].Problem, "survives COMMIT") || !strings.Contains(got[1].Problem, "survives ROLLBACK") {
		t.Fatalf("Run = %q, %v", lines(got), err)
	}
}

func TestRunReportsADatabaseFailureAsAnError(t *testing.T) {
	for _, call := range []string{"tenants", "rows", "visible", "setting"} {
		t.Run(call, func(t *testing.T) {
			db := &fakeDatabase{failing: call, tenants: []string{"a", "b"}, rows: map[string]int64{"b": 1}}
			if _, err := Run(context.Background(), db, oneTable(), Options{}); !errors.Is(err, errDatabase) {
				t.Fatalf("Run error = %v", err)
			}
		})
	}
}
