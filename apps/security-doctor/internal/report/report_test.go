package report

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"security-doctor/internal/finding"
)

var errWrite = errors.New("disk full")

// failingWriter fails every write.
type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) {
	return 0, errWrite
}

var (
	failed       = finding.New("B.3", "role app_runtime", "holds TRUNCATE")
	inconclusive = finding.NewInconclusive("B.7", "table Reward", "has no rows")
)

func TestSummariseCountsAnInconclusiveProbeAsAFailureOrAWarning(t *testing.T) {
	ci := Summarise([]finding.Finding{inconclusive}, true)
	if ci.Healthy || len(ci.Findings) != 1 || ExitCode(ci) != ExitFindings {
		t.Fatalf("CI result = %+v", ci)
	}
	production := Summarise([]finding.Finding{inconclusive}, false)
	if !production.Healthy || len(production.Warnings) != 1 || ExitCode(production) != ExitHealthy {
		t.Fatalf("production result = %+v", production)
	}
	broken := Summarise([]finding.Finding{failed, inconclusive}, false)
	if broken.Healthy || ExitCode(broken) != ExitFindings {
		t.Fatalf("broken result = %+v", broken)
	}
}

func TestWriteText(t *testing.T) {
	var healthy bytes.Buffer
	if err := WriteText(&healthy, Summarise([]finding.Finding{inconclusive}, false)); err != nil {
		t.Fatalf("WriteText: %v", err)
	}
	if want := "! [B.7] table Reward has no rows (warning)\n✓ Tenant isolation holds on this database.\n"; healthy.String() != want {
		t.Fatalf("WriteText = %q", healthy.String())
	}
	var broken bytes.Buffer
	if err := WriteText(&broken, Summarise([]finding.Finding{failed}, true)); err != nil {
		t.Fatalf("WriteText: %v", err)
	}
	if !strings.HasPrefix(broken.String(), "✗ [B.3] role app_runtime holds TRUNCATE\n✗ 1 finding(s)") {
		t.Fatalf("WriteText = %q", broken.String())
	}
	if err := WriteText(failingWriter{}, Summarise(nil, true)); !errors.Is(err, errWrite) {
		t.Fatalf("WriteText error = %v", err)
	}
}

func TestWriteJSON(t *testing.T) {
	var out bytes.Buffer
	if err := WriteJSON(&out, Summarise([]finding.Finding{failed}, true)); err != nil {
		t.Fatalf("WriteJSON: %v", err)
	}
	var decoded Result
	if err := json.Unmarshal(out.Bytes(), &decoded); err != nil || decoded.Healthy || len(decoded.Findings) != 1 || len(decoded.Warnings) != 0 {
		t.Fatalf("WriteJSON = %s (%v)", out.String(), err)
	}
	if err := WriteJSON(failingWriter{}, Summarise(nil, true)); !errors.Is(err, errWrite) {
		t.Fatalf("WriteJSON error = %v", err)
	}
}
