package checks

import (
	"fmt"
	"strings"

	"security-doctor/internal/finding"
)

// CheckMemberships is B.1: the application's roles are members of nothing. SET ROLE to a role it belongs to
// would escape every policy without any attribute on the role itself.
func CheckMemberships(memberships []Membership) []finding.Finding {
	findings := make([]finding.Finding, 0, len(memberships))
	for _, membership := range memberships {
		var powers []string
		if membership.IsSuperuser {
			powers = append(powers, "SUPERUSER")
		}
		if membership.BypassesRLS {
			powers = append(powers, "BYPASSRLS")
		}
		if membership.OwnsTables {
			powers = append(powers, "owns application tables")
		}
		why := ""
		if len(powers) > 0 {
			why = fmt.Sprintf(" (%s: SET ROLE to it escapes row-level security)", strings.Join(powers, ", "))
		}
		findings = append(findings, finding.New("B.1", "role "+membership.Role, fmt.Sprintf("is a member of %s%s; roles.ts declares no membership", membership.Reached, why)))
	}
	return findings
}
