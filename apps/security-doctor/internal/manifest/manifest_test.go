package manifest

import (
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const validManifest = `{
  "version": 1,
  "generatedBy": "test",
  "roles": ["app_runtime"],
  "runtimeRole": "app_runtime",
  "unfilteredPrivileges": ["TRUNCATE"],
  "withheldPrivileges": [{"table": "AuditLog", "privileges": ["UPDATE"]}],
  "tenantTables": [{"table": "Reward", "column": "tenantId", "mode": "bound", "policy": "reward_tenant_boundary", "role": "app_runtime", "condition": "c", "requiresLeadingIndex": true}],
  "tenantBoundaryExemptions": [],
  "pooledLogin": {"role": "app_pooled_login", "memberOf": "app_runtime", "defaultRole": "app_runtime"}
}`

func TestParseReadsAValidManifest(t *testing.T) {
	parsed, err := Parse(strings.NewReader(validManifest))
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if parsed.RuntimeRole != "app_runtime" || parsed.PooledLogin.Role != "app_pooled_login" {
		t.Fatalf("unexpected manifest: %+v", parsed)
	}
	if names := parsed.TenantTableNames(); !slices.Equal(names, []string{"Reward"}) {
		t.Fatalf("TenantTableNames = %v", names)
	}
}

func TestParseRefusesWhatItCannotTrust(t *testing.T) {
	cases := map[string]string{
		"not JSON":         "{",
		"unknown field":    strings.Replace(validManifest, `"version": 1,`, `"version": 1, "extra": true,`, 1),
		"another version":  strings.Replace(validManifest, `"version": 1`, `"version": 2`, 1),
		"no roles":         strings.Replace(validManifest, `"roles": ["app_runtime"]`, `"roles": []`, 1),
		"no runtime role":  strings.Replace(validManifest, `"runtimeRole": "app_runtime"`, `"runtimeRole": ""`, 1),
		"no tenant tables": strings.Replace(validManifest, `"tenantTables": [{"table": "Reward", "column": "tenantId", "mode": "bound", "policy": "reward_tenant_boundary", "role": "app_runtime", "condition": "c", "requiresLeadingIndex": true}]`, `"tenantTables": []`, 1),
	}
	for name, source := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := Parse(strings.NewReader(source)); !errors.Is(err, ErrInvalid) {
				t.Fatalf("Parse(%s) error = %v, want ErrInvalid", name, err)
			}
		})
	}
}

func TestLoadReadsTheCommittedManifest(t *testing.T) {
	parsed, err := Load(filepath.Join("..", "..", "..", "api", "prisma", "rls", "manifest.json"))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(parsed.TenantTables) == 0 || !slices.Contains(parsed.Roles, parsed.RuntimeRole) {
		t.Fatalf("the committed manifest is incomplete: %+v", parsed)
	}
}

func TestLoadReportsAMissingFile(t *testing.T) {
	if _, err := Load(filepath.Join(t.TempDir(), "missing.json")); err == nil || !strings.Contains(err.Error(), "open manifest") {
		t.Fatalf("Load error = %v", err)
	}
}
