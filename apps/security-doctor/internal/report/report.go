// Package report writes the doctor's findings as text for a person or JSON for a pipeline, and decides the exit
// code.
package report

import (
	"encoding/json"
	"fmt"
	"io"

	"security-doctor/internal/finding"
)

// Exit codes, as documented in the README.
const (
	// ExitHealthy means every check passed.
	ExitHealthy = 0
	// ExitFindings means a check failed, or the probe was inconclusive where that counts as a failure.
	ExitFindings = 1
	// ExitUsage means the doctor could not run: a bad flag, a missing manifest or no database connection.
	ExitUsage = 2
)

// Result is the doctor's whole answer.
type Result struct {
	Healthy  bool              `json:"healthy"`
	Findings []finding.Finding `json:"findings"`
	// Warnings are inconclusive probe results treated as warnings (production).
	Warnings []finding.Finding `json:"warnings"`
}

// Summarise splits findings into failures and warnings. With inconclusiveFails, an inconclusive probe is a
// failure (CI: the fixture must have rows); otherwise it is a warning (production: a young deployment may not).
func Summarise(findings []finding.Finding, inconclusiveFails bool) Result {
	result := Result{Findings: []finding.Finding{}, Warnings: []finding.Finding{}}
	for _, found := range findings {
		if found.Severity == finding.Inconclusive && !inconclusiveFails {
			result.Warnings = append(result.Warnings, found)
			continue
		}
		result.Findings = append(result.Findings, found)
	}
	result.Healthy = len(result.Findings) == 0
	return result
}

// ExitCode is the process exit code for result.
func ExitCode(result Result) int {
	if result.Healthy {
		return ExitHealthy
	}
	return ExitFindings
}

// WriteJSON writes result as one JSON document.
func WriteJSON(writer io.Writer, result Result) error {
	encoder := json.NewEncoder(writer)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(result); err != nil {
		return fmt.Errorf("write JSON report: %w", err)
	}
	return nil
}

// WriteText writes result for a person: one line per finding, then a verdict.
func WriteText(writer io.Writer, result Result) error {
	lines := make([]string, 0, len(result.Findings)+len(result.Warnings)+1)
	for _, found := range result.Findings {
		lines = append(lines, fmt.Sprintf("✗ [%s] %s %s", found.Check, found.Subject, found.Problem))
	}
	for _, found := range result.Warnings {
		lines = append(lines, fmt.Sprintf("! [%s] %s %s (warning)", found.Check, found.Subject, found.Problem))
	}
	if result.Healthy {
		lines = append(lines, "✓ Tenant isolation holds on this database.")
	} else {
		lines = append(lines, fmt.Sprintf("✗ %d finding(s): tenant isolation is not enforced as declared. See docs/technical/operations/security-doctor.md.", len(result.Findings)))
	}
	for _, line := range lines {
		if _, err := fmt.Fprintln(writer, line); err != nil {
			return fmt.Errorf("write report: %w", err)
		}
	}
	return nil
}
