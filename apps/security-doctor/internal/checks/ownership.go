package checks

import "security-doctor/internal/finding"

// CheckOwnership is B.2: none of the application's roles owns a table. An owner can DISABLE ROW LEVEL SECURITY.
func CheckOwnership(owners []TableOwner) []finding.Finding {
	findings := make([]finding.Finding, 0, len(owners))
	for _, owned := range owners {
		findings = append(findings, finding.New("B.2", "table "+owned.Table, "is owned by "+owned.Owner+", which could DISABLE ROW LEVEL SECURITY on it"))
	}
	return findings
}
