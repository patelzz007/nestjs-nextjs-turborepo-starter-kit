package checks

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

const boundCondition = `(( SELECT app_rls_bypass_on('Reward'::text) AS app_rls_bypass_on) OR (( SELECT app_current_tenant_id() AS app_current_tenant_id) IS NULL) OR (("tenantId")::text = ( SELECT app_current_tenant_id() AS app_current_tenant_id)))`

func declared() manifest.Manifest {
	return manifest.Manifest{
		Version:              1,
		Roles:                []string{"app_runtime", "app_retention"},
		RuntimeRole:          "app_runtime",
		UnfilteredPrivileges: []string{"TRUNCATE", "REFERENCES", "TRIGGER"},
		WithheldPrivileges:   []manifest.WithheldPrivilege{{Table: "AuditLog", Privileges: []string{"UPDATE", "DELETE"}}},
		TenantTables: []manifest.TenantTable{
			{Table: "Reward", Column: "tenantId", Mode: "bound", Policy: "reward_tenant_boundary", Role: "app_runtime", RequiresLeadingIndex: true},
			{Table: "Exempted", Column: "tenantId", Mode: "bound", Policy: "exempted_tenant_boundary", Role: "app_runtime", RequiresLeadingIndex: false},
		},
		TenantBoundaryExemptions: []string{"Exempted"},
		PooledLogin:              manifest.PooledLogin{Role: "app_pooled_login", MemberOf: "app_runtime", DefaultRole: "app_runtime"},
	}
}

func healthyPolicy() Policy {
	return Policy{Table: "Reward", Name: "reward_tenant_boundary", Restrictive: true, Command: "ALL", Roles: []string{"app_runtime"}, Using: boundCondition, WithCheck: boundCondition}
}

func problems(findings []finding.Finding) []string {
	out := make([]string, 0, len(findings))
	for _, found := range findings {
		out = append(out, found.Check+" "+found.Subject+" "+found.Problem)
	}
	return out
}

func TestCheckMembershipsNamesEveryMembershipAndItsPowers(t *testing.T) {
	got := problems(CheckMemberships([]Membership{
		{Role: "app_runtime", Reached: "app_owner"},
		{Role: "app_retention", Reached: "postgres", IsSuperuser: true, BypassesRLS: true, OwnsTables: true},
	}))
	want := []string{
		"B.1 role app_runtime is a member of app_owner; roles.ts declares no membership",
		"B.1 role app_retention is a member of postgres (SUPERUSER, BYPASSRLS, owns application tables: SET ROLE to it escapes row-level security); roles.ts declares no membership",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("CheckMemberships = %q", got)
	}
}

func TestCheckOwnershipNamesEveryOwnedTable(t *testing.T) {
	got := problems(CheckOwnership([]TableOwner{{Table: "Reward", Owner: "app_runtime"}}))
	if !slices.Equal(got, []string{"B.2 table Reward is owned by app_runtime, which could DISABLE ROW LEVEL SECURITY on it"}) {
		t.Fatalf("CheckOwnership = %q", got)
	}
}

func TestCheckPrivileges(t *testing.T) {
	got := problems(CheckPrivileges([]Grant{
		{Table: "Reward", Role: "app_retention", Privilege: "TRUNCATE"},
		{Table: "AuditLog", Role: "app_runtime", Privilege: "UPDATE"},
		{Table: "AuditLog", Role: "app_runtime", Privilege: "SELECT"},
		{Table: "AuditLog", Role: "app_retention", Privilege: "DELETE"},
	}, declared()))
	want := []string{
		"B.3 role app_retention holds TRUNCATE on Reward, which row-level security does not filter",
		"B.3 role app_runtime holds UPDATE on AuditLog, which withheld-privileges.ts withholds",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("CheckPrivileges = %q", got)
	}
}

func TestCheckBoundariesPassesTheGeneratedPolicyAndSkipsAnExemption(t *testing.T) {
	if got := CheckBoundaries([]Policy{healthyPolicy()}, declared()); len(got) != 0 {
		t.Fatalf("CheckBoundaries = %q", problems(got))
	}
}

func TestCheckBoundariesNamesAMissingPolicy(t *testing.T) {
	got := problems(CheckBoundaries(nil, declared()))
	if !slices.Equal(got, []string{"B.4 table Reward has no reward_tenant_boundary policy (run pnpm tools db:apply-security)"}) {
		t.Fatalf("CheckBoundaries = %q", got)
	}
}

func TestCheckBoundariesNamesEveryWayAPolicyWasChanged(t *testing.T) {
	broken := healthyPolicy()
	broken.Restrictive = false
	broken.Command = "SELECT"
	broken.Roles = []string{"public"}
	broken.Using = "true"
	got := problems(CheckBoundaries([]Policy{broken}, declared()))
	for _, want := range []string{"is PERMISSIVE", "applies to SELECT only", "applies to public, not app_runtime", "checks writes differently from reads", "does not check app_rls_bypass_on('Reward'", "does not check app_current_tenant_id()", `does not check "tenantId"`} {
		if !slices.ContainsFunc(got, func(line string) bool { return strings.Contains(line, want) }) {
			t.Errorf("missing %q in %q", want, got)
		}
	}
}

func TestConditionPartsFollowTheModeAndHowPostgreSQLPrintsTheColumn(t *testing.T) {
	required := conditionParts(manifest.TenantTable{Table: "Tenant", Column: "id", Mode: "bindingRequiredOrPlatform"})
	if !slices.Equal(required, []string{"app_rls_bypass_on('Tenant'", "app_current_tenant_id()", "id", "IS NOT NULL", "id IS NULL"}) {
		t.Fatalf("conditionParts = %q", required)
	}
	platform := conditionParts(manifest.TenantTable{Table: "T", Column: "tenantId", Mode: "boundOrPlatform"})
	if !slices.Contains(platform, `"tenantId" IS NULL`) || slices.Contains(platform, "IS NOT NULL") {
		t.Fatalf("conditionParts = %q", platform)
	}
}

func TestCheckLeadingIndexes(t *testing.T) {
	if got := IndexedTables(declared()); !slices.Equal(got, []string{"Reward"}) {
		t.Fatalf("IndexedTables = %v", got)
	}
	if got := CheckLeadingIndexes([]string{"Reward"}, declared()); len(got) != 0 {
		t.Fatalf("CheckLeadingIndexes = %q", problems(got))
	}
	got := problems(CheckLeadingIndexes(nil, declared()))
	if !slices.Equal(got, []string{"B.5 table Reward has no index whose first column is tenantId, so every RLS check scans the table"}) {
		t.Fatalf("CheckLeadingIndexes = %q", got)
	}
}

func TestCheckPooledLogin(t *testing.T) {
	if got := CheckPooledLogin(LoginRole{}, declared()); got != nil {
		t.Fatalf("an absent pooled login is fine, got %q", problems(got))
	}
	healthy := LoginRole{Exists: true, MemberOf: []string{"app_runtime"}, DefaultRole: "app_runtime"}
	if got := CheckPooledLogin(healthy, declared()); len(got) != 0 {
		t.Fatalf("CheckPooledLogin = %q", problems(got))
	}
	got := problems(CheckPooledLogin(LoginRole{Exists: true, Inherits: true, MemberOf: []string{"app_runtime", "postgres"}, DefaultRole: ""}, declared()))
	want := []string{
		"B.6 role app_pooled_login is INHERIT, so it holds its roles' privileges without SET ROLE; make it NOINHERIT",
		`B.6 role app_pooled_login defaults to role "", not app_runtime (ALTER ROLE app_pooled_login SET role = 'app_runtime')`,
		"B.6 role app_pooled_login is a member of [app_runtime, postgres], not of app_runtime alone",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("CheckPooledLogin = %q", got)
	}
}

// fakeCatalog answers with fixed facts, or fails the named read.
type fakeCatalog struct {
	failing     string
	memberships []Membership
	policies    []Policy
	indexed     []string
	login       LoginRole
}

var errRead = errors.New("read failed")

func (f fakeCatalog) fail(name string) error {
	if f.failing == name {
		return errRead
	}
	return nil
}

func (f fakeCatalog) Memberships(context.Context, []string) ([]Membership, error) {
	return f.memberships, f.fail("memberships")
}

func (f fakeCatalog) TableOwners(context.Context, []string) ([]TableOwner, error) {
	return nil, f.fail("owners")
}

func (f fakeCatalog) Grants(context.Context, []string) ([]Grant, error) {
	return nil, f.fail("grants")
}

func (f fakeCatalog) Policies(context.Context, []string) ([]Policy, error) {
	return f.policies, f.fail("policies")
}

func (f fakeCatalog) TablesWithLeadingIndex(context.Context, []string, string) ([]string, error) {
	return f.indexed, f.fail("indexes")
}

func (f fakeCatalog) Login(context.Context, string) (LoginRole, error) {
	return f.login, f.fail("login")
}

func TestRunCombinesEveryCheck(t *testing.T) {
	healthy := fakeCatalog{policies: []Policy{healthyPolicy()}, indexed: []string{"Reward"}}
	if got, err := Run(context.Background(), healthy, declared()); err != nil || len(got) != 0 {
		t.Fatalf("Run(healthy) = %q, %v", problems(got), err)
	}
	broken := healthy
	broken.memberships = []Membership{{Role: "app_runtime", Reached: "postgres"}}
	got, err := Run(context.Background(), broken, declared())
	if err != nil || len(got) != 1 || got[0].Check != "B.1" {
		t.Fatalf("Run(broken) = %q, %v", problems(got), err)
	}
}

func TestRunReportsAnUnreadableCatalogueAsAnError(t *testing.T) {
	for _, read := range []string{"memberships", "owners", "grants", "policies", "indexes", "login"} {
		t.Run(read, func(t *testing.T) {
			if _, err := Run(context.Background(), fakeCatalog{failing: read}, declared()); !errors.Is(err, errRead) {
				t.Fatalf("Run error = %v", err)
			}
		})
	}
}
