package checks

import (
	"fmt"
	"slices"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

// CheckPrivileges is B.3: no application role holds a privilege row-level security does not filter (TRUNCATE,
// REFERENCES, TRIGGER), and the runtime role holds none of its withheld privileges (append-only and
// never-deleted tables, prisma/security/withheld-privileges.ts).
func CheckPrivileges(grants []Grant, declared manifest.Manifest) []finding.Finding {
	var findings []finding.Finding
	withheld := make(map[string][]string, len(declared.WithheldPrivileges))
	for _, entry := range declared.WithheldPrivileges {
		withheld[entry.Table] = entry.Privileges
	}
	for _, grant := range grants {
		if slices.Contains(declared.UnfilteredPrivileges, grant.Privilege) {
			findings = append(findings, finding.New("B.3", "role "+grant.Role, fmt.Sprintf("holds %s on %s, which row-level security does not filter", grant.Privilege, grant.Table)))
			continue
		}
		if grant.Role == declared.RuntimeRole && slices.Contains(withheld[grant.Table], grant.Privilege) {
			findings = append(findings, finding.New("B.3", "role "+grant.Role, fmt.Sprintf("holds %s on %s, which withheld-privileges.ts withholds", grant.Privilege, grant.Table)))
		}
	}
	return findings
}
