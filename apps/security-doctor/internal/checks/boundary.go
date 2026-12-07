package checks

import (
	"fmt"
	"regexp"
	"slices"
	"strings"

	"security-doctor/internal/finding"
	"security-doctor/internal/manifest"
)

// CheckBoundaries is B.4: every tenant table has its RESTRICTIVE boundary policy, for every command and the
// runtime role only, checking reads and writes alike with the generated condition's parts. PostgreSQL stores a
// normalised form of the condition, so the doctor checks what it must contain rather than the exact text.
func CheckBoundaries(policies []Policy, declared manifest.Manifest) []finding.Finding {
	byTable := make(map[string]Policy, len(policies))
	for _, policy := range policies {
		byTable[policy.Table+"\x00"+policy.Name] = policy
	}
	var findings []finding.Finding
	for _, table := range declared.TenantTables {
		if slices.Contains(declared.TenantBoundaryExemptions, table.Table) {
			continue
		}
		subject := "table " + table.Table
		policy, found := byTable[table.Table+"\x00"+table.Policy]
		if !found {
			findings = append(findings, finding.New("B.4", subject, fmt.Sprintf("has no %s policy (run pnpm tools db:apply-security)", table.Policy)))
			continue
		}
		findings = append(findings, boundaryShape(subject, policy, table)...)
	}
	return findings
}

func boundaryShape(subject string, policy Policy, table manifest.TenantTable) []finding.Finding {
	var findings []finding.Finding
	problem := func(text string) {
		findings = append(findings, finding.New("B.4", subject, fmt.Sprintf("%s %s", table.Policy, text)))
	}
	if !policy.Restrictive {
		problem("is PERMISSIVE, so the table's other policies can widen past it")
	}
	if policy.Command != "ALL" {
		problem(fmt.Sprintf("applies to %s only, not to every command", policy.Command))
	}
	if !slices.Equal(policy.Roles, []string{table.Role}) {
		problem(fmt.Sprintf("applies to %s, not %s", strings.Join(policy.Roles, ", "), table.Role))
	}
	if policy.Using != policy.WithCheck {
		problem("checks writes differently from reads")
	}
	for _, part := range conditionParts(table) {
		if !strings.Contains(policy.Using, part) {
			problem(fmt.Sprintf("does not check %s (the condition was changed by hand)", part))
		}
	}
	return findings
}

// plainIdentifier is a name PostgreSQL prints without quotes (lower case letters, digits and underscores).
var plainIdentifier = regexp.MustCompile(`^[a-z_][a-z0-9_]*$`)

// printedIdentifier is how PostgreSQL prints a column name in a stored expression: bare when it needs no quotes.
func printedIdentifier(name string) string {
	if plainIdentifier.MatchString(name) {
		return name
	}
	return fmt.Sprintf(`"%s"`, name)
}

// conditionParts are the pieces of the generated condition every mode keeps through PostgreSQL's normalisation.
func conditionParts(table manifest.TenantTable) []string {
	column := printedIdentifier(table.Column)
	parts := []string{
		fmt.Sprintf("app_rls_bypass_on('%s'", table.Table),
		"app_current_tenant_id()",
		column,
	}
	if strings.HasPrefix(table.Mode, "bindingRequired") {
		parts = append(parts, "IS NOT NULL")
	}
	if strings.HasSuffix(table.Mode, "OrPlatform") {
		parts = append(parts, column+" IS NULL")
	}
	return parts
}
