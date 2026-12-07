package checks

import (
	"context"
	"fmt"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

// Run reads every fact and runs B.1–B.6. An error means the catalogue could not be read (exit code 2), never a
// finding.
func Run(ctx context.Context, catalog Catalog, declared manifest.Manifest) ([]finding.Finding, error) {
	memberships, err := catalog.Memberships(ctx, declared.Roles)
	if err != nil {
		return nil, fmt.Errorf("read role memberships: %w", err)
	}
	owners, err := catalog.TableOwners(ctx, declared.Roles)
	if err != nil {
		return nil, fmt.Errorf("read table owners: %w", err)
	}
	grants, err := catalog.Grants(ctx, declared.Roles)
	if err != nil {
		return nil, fmt.Errorf("read table privileges: %w", err)
	}
	policies, err := catalog.Policies(ctx, declared.TenantTableNames())
	if err != nil {
		return nil, fmt.Errorf("read policies: %w", err)
	}
	indexed, err := catalog.TablesWithLeadingIndex(ctx, IndexedTables(declared), TenantColumn)
	if err != nil {
		return nil, fmt.Errorf("read indexes: %w", err)
	}
	login, err := catalog.Login(ctx, declared.PooledLogin.Role)
	if err != nil {
		return nil, fmt.Errorf("read the pooled login: %w", err)
	}
	var findings []finding.Finding
	findings = append(findings, CheckMemberships(memberships)...)
	findings = append(findings, CheckOwnership(owners)...)
	findings = append(findings, CheckPrivileges(grants, declared)...)
	findings = append(findings, CheckBoundaries(policies, declared)...)
	findings = append(findings, CheckLeadingIndexes(indexed, declared)...)
	findings = append(findings, CheckPooledLogin(login, declared)...)
	return findings, nil
}
