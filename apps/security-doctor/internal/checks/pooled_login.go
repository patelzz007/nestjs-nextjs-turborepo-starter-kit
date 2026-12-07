package checks

import (
	"fmt"
	"slices"
	"strings"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

// CheckPooledLogin is B.6: when the transaction-pooler login exists, it is NOINHERIT, defaults to the runtime
// role and belongs to that role alone. Otherwise a statement outside a transaction runs unrestricted. A
// deployment without a pooler has no such login, which is fine.
func CheckPooledLogin(login LoginRole, declared manifest.Manifest) []finding.Finding {
	if !login.Exists {
		return nil
	}
	expected := declared.PooledLogin
	subject := "role " + expected.Role
	var findings []finding.Finding
	if login.Inherits {
		findings = append(findings, finding.New("B.6", subject, "is INHERIT, so it holds its roles' privileges without SET ROLE; make it NOINHERIT"))
	}
	if login.DefaultRole != expected.DefaultRole {
		findings = append(findings, finding.New("B.6", subject, fmt.Sprintf("defaults to role %q, not %s (ALTER ROLE %s SET role = '%s')", login.DefaultRole, expected.DefaultRole, expected.Role, expected.DefaultRole)))
	}
	if !slices.Equal(login.MemberOf, []string{expected.MemberOf}) {
		findings = append(findings, finding.New("B.6", subject, fmt.Sprintf("is a member of [%s], not of %s alone", strings.Join(login.MemberOf, ", "), expected.MemberOf)))
	}
	return findings
}
