package finding

import "testing"

func TestNewAndNewInconclusive(t *testing.T) {
	if got := New("B.1", "role x", "is bad"); got != (Finding{Check: "B.1", Severity: Fail, Subject: "role x", Problem: "is bad"}) {
		t.Fatalf("New = %+v", got)
	}
	if got := NewInconclusive("B.7", "table y", "has no rows"); got.Severity != Inconclusive || got.Check != "B.7" {
		t.Fatalf("NewInconclusive = %+v", got)
	}
}
