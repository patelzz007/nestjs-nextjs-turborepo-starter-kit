// Package probe is check B.7: a read-only two-tenant probe through the runtime role. Bound to tenant A, the
// runtime role must see none of tenant B's rows in any tenant table, and no session setting may survive the end
// of a transaction. It compares counts only; it never reads or prints a row's content.
package probe

import (
	"context"
	"fmt"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

// Database is what the probe needs from PostgreSQL. Every method only reads; the bound reads run in a
// transaction that is rolled back.
type Database interface {
	// TenantsWithRows lists the tenants with at least one row in table, most rows first.
	TenantsWithRows(ctx context.Context, table, column string) ([]string, error)
	// CountRows counts tenant's rows in table as the connecting login (which must see every row).
	CountRows(ctx context.Context, table, column, tenant string) (int64, error)
	// CountVisible counts tenant's rows in table as role, bound to boundTenant.
	CountVisible(ctx context.Context, role, boundTenant, table, column, tenant string) (int64, error)
	// TenantSettingAfter binds a tenant inside a transaction, ends it (commit or rollback) and returns what the
	// session's tenant setting holds afterwards.
	TenantSettingAfter(ctx context.Context, commit bool) (string, error)
}

// Options picks the two tenants. Empty means: pick, per table, the two tenants with the most rows.
type Options struct {
	TenantA string
	TenantB string
}

// Run probes every tenant table of the manifest.
func Run(ctx context.Context, db Database, declared manifest.Manifest, options Options) ([]finding.Finding, error) {
	var findings []finding.Finding
	for _, table := range declared.TenantTables {
		tableFindings, err := probeTable(ctx, db, declared.RuntimeRole, table, options)
		if err != nil {
			return nil, err
		}
		findings = append(findings, tableFindings...)
	}
	for _, commit := range []bool{true, false} {
		left, err := db.TenantSettingAfter(ctx, commit)
		if err != nil {
			return nil, fmt.Errorf("probe the session settings: %w", err)
		}
		if left != "" {
			end := "ROLLBACK"
			if commit {
				end = "COMMIT"
			}
			findings = append(findings, finding.New("B.7", "session setting app.current_tenant_id", fmt.Sprintf("survives %s (holds %q): a pooled connection would carry one request's tenant into the next", end, left)))
		}
	}
	return findings, nil
}

func probeTable(ctx context.Context, db Database, role string, table manifest.TenantTable, options Options) ([]finding.Finding, error) {
	subject := "table " + table.Table
	tenantA, tenantB, err := pickTenants(ctx, db, table, options)
	if err != nil {
		return nil, err
	}
	if tenantA == "" || tenantB == "" {
		return []finding.Finding{finding.NewInconclusive("B.7", subject, "fewer than two tenants have rows, so nothing could be compared")}, nil
	}
	rowsOfB, err := db.CountRows(ctx, table.Table, table.Column, tenantB)
	if err != nil {
		return nil, fmt.Errorf("count %s rows: %w", table.Table, err)
	}
	if rowsOfB == 0 {
		return []finding.Finding{finding.NewInconclusive("B.7", subject, "tenant B has no row, so nothing could be compared")}, nil
	}
	seen, err := db.CountVisible(ctx, role, tenantA, table.Table, table.Column, tenantB)
	if err != nil {
		return nil, fmt.Errorf("probe %s as %s: %w", table.Table, role, err)
	}
	if seen > 0 {
		return []finding.Finding{finding.New("B.7", subject, fmt.Sprintf("bound to one tenant, %s sees %d of another tenant's %d row(s)", role, seen, rowsOfB))}, nil
	}
	return nil, nil
}

func pickTenants(ctx context.Context, db Database, table manifest.TenantTable, options Options) (string, string, error) {
	if options.TenantA != "" && options.TenantB != "" {
		return options.TenantA, options.TenantB, nil
	}
	tenants, err := db.TenantsWithRows(ctx, table.Table, table.Column)
	if err != nil {
		return "", "", fmt.Errorf("find tenants with rows in %s: %w", table.Table, err)
	}
	if len(tenants) < 2 {
		return "", "", nil
	}
	first, second := tenants[0], tenants[1]
	return first, second, nil
}
