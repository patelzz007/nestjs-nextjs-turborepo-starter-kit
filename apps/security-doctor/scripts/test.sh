#!/bin/sh
# The doctor's tests, with every listed package held to 100% statement coverage (the repository's coverage rule).
#
#   scripts/test.sh unit          no database: the pure packages (checks, probe, report, manifest, finding)
#   scripts/test.sh integration   SECURITY_DOCTOR_TEST_DATABASE_URL names a throwaway database: every package,
#                                 unit and integration coverage merged (the e2e step runs this)
#
# Coverage data goes to a fresh temporary folder each run; nothing in the repository is written.
set -eu
cd "$(dirname "$0")/.."

mode="${1:-unit}"
pure="security-doctor/internal/checks,security-doctor/internal/finding,security-doctor/internal/manifest,security-doctor/internal/probe,security-doctor/internal/report"
case "$mode" in
unit)
	tags=""
	packages="$pure"
	;;
integration)
	if [ -z "${SECURITY_DOCTOR_TEST_DATABASE_URL:-}" ]; then
		echo "scripts/test.sh integration: SECURITY_DOCTOR_TEST_DATABASE_URL must name a throwaway database" >&2
		exit 2
	fi
	tags="integration"
	packages="security-doctor,security-doctor/internal/catalog,security-doctor/internal/pgprobe,$pure"
	;;
*)
	echo "scripts/test.sh: unknown mode $mode (unit or integration)" >&2
	exit 2
	;;
esac

coverage="$(mktemp -d "${TMPDIR:-/tmp}/security-doctor-coverage.XXXXXX")"
go test -count=1 -tags "$tags" -cover -coverpkg="$packages" ./... -args -test.gocoverdir="$coverage"

report="$(go tool covdata percent -i="$coverage" -pkg="$packages")"
echo "$report"
echo "$report" | awk '
	$NF == "statements" && $(NF - 2) != "100.0%" { short = short "\n  " $1 " " $(NF - 2) }
	END { if (short != "") { print "Below 100% statement coverage:" short > "/dev/stderr"; exit 1 } }
'
