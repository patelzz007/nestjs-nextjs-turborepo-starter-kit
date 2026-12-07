// Package finding is what every check reports: one broken guarantee, named so an operator can fix it.
package finding

// Severity says how a finding affects the exit code.
type Severity string

const (
	// Fail is a broken guarantee: the database does not enforce tenant isolation as declared.
	Fail Severity = "fail"
	// Inconclusive means the active probe had nothing to compare (a tenant with no rows). It fails in CI,
	// where the fixture must have rows, and is a warning in production, where a young deployment may not.
	Inconclusive Severity = "inconclusive"
)

// Finding is one result line.
type Finding struct {
	// Check is the plan's check id, such as "B.1".
	Check string `json:"check"`
	// Severity is Fail or Inconclusive.
	Severity Severity `json:"severity"`
	// Subject names what is wrong: a role, a table or a policy.
	Subject string `json:"subject"`
	// Problem says what is wrong with it, in plain words.
	Problem string `json:"problem"`
}

// New returns a failing finding.
func New(check, subject, problem string) Finding {
	return Finding{Check: check, Severity: Fail, Subject: subject, Problem: problem}
}

// NewInconclusive returns an inconclusive finding.
func NewInconclusive(check, subject, problem string) Finding {
	return Finding{Check: check, Severity: Inconclusive, Subject: subject, Problem: problem}
}
