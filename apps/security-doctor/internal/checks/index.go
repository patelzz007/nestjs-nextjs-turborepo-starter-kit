package checks

import (
	"slices"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

// TenantColumn is the column every tenant table's boundary and leading index use.
const TenantColumn = "tenantId"

// IndexedTables names the tenant tables that must be indexed by tenant first.
func IndexedTables(declared manifest.Manifest) []string {
	var tables []string
	for _, table := range declared.TenantTables {
		if table.RequiresLeadingIndex {
			tables = append(tables, table.Table)
		}
	}
	return tables
}

// CheckLeadingIndexes is B.5: every tenant table has an index whose first column is tenantId. Without one,
// every row-level security check is a sequential scan: an outage under load.
func CheckLeadingIndexes(indexed []string, declared manifest.Manifest) []finding.Finding {
	var findings []finding.Finding
	for _, table := range IndexedTables(declared) {
		if !slices.Contains(indexed, table) {
			findings = append(findings, finding.New("B.5", "table "+table, "has no index whose first column is tenantId, so every RLS check scans the table"))
		}
	}
	return findings
}
