//go:build integration

package pgprobe

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5"

	"security-doctor/internal/dbtest"
)

// Two tenants of the probe's own. The probe opens its own transactions, so the rows are committed here and
// deleted again when the test ends (the database is a throwaway copy).
const (
	tenantA = "019b76da-a810-7000-8003-0000000000a1"
	tenantB = "019b76da-a810-7000-8003-0000000000b1"
)

// probeTenantRows is one tenant and its slug-history row.
type probeTenantRows struct {
	tenant, slug, historyID, oldSlug string
}

func seedTwoTenants(t *testing.T, conn *pgx.Conn) {
	t.Helper()
	rows := []probeTenantRows{
		{tenant: tenantA, slug: "doctor-a", historyID: "019b76da-a810-7000-8003-0000000000a2", oldSlug: "doctor-old-a"},
		{tenant: tenantB, slug: "doctor-b", historyID: "019b76da-a810-7000-8003-0000000000b2", oldSlug: "doctor-old-b"},
	}
	for _, row := range rows {
		dbtest.Exec(t, conn, `INSERT INTO public."Tenant" (id, slug, "displayName", "lifecycleState", "timeZone", "createdAt", "updatedAt") VALUES ('`+row.tenant+`', '`+row.slug+`', 'Doctor probe', 'ACTIVE', 'UTC', 0, 0)`)
		dbtest.Exec(t, conn, `INSERT INTO public."TenantSlugHistory" (id, "tenantId", slug, "createdAt", "updatedAt") VALUES ('`+row.historyID+`', '`+row.tenant+`', '`+row.oldSlug+`', 0, 0)`)
	}
	t.Cleanup(func() {
		cleanup := dbtest.Connect(t)
		dbtest.Exec(t, cleanup, `DELETE FROM public."TenantSlugHistory" WHERE "tenantId" IN ('`+tenantA+`', '`+tenantB+`')`)
		dbtest.Exec(t, cleanup, `DELETE FROM public."Tenant" WHERE id IN ('`+tenantA+`', '`+tenantB+`')`)
	})
}

func TestStoreCountsAndProbesThroughTheRuntimeRole(t *testing.T) {
	conn := dbtest.Connect(t)
	seedTwoTenants(t, conn)
	store := NewStore(conn)
	ctx := context.Background()
	tenants, err := store.TenantsWithRows(ctx, "TenantSlugHistory", "tenantId")
	if err != nil || len(tenants) < 2 {
		t.Fatalf("TenantsWithRows = %v, %v", tenants, err)
	}
	if count, err := store.CountRows(ctx, "TenantSlugHistory", "tenantId", tenantB); err != nil || count != 1 {
		t.Fatalf("CountRows = %d, %v", count, err)
	}
	// The runtime role is bound to tenant A: the boundary keeps every one of tenant B's rows out of sight.
	if seen, err := store.CountVisible(ctx, "app_runtime", tenantA, "TenantSlugHistory", "tenantId", tenantB); err != nil || seen != 0 {
		t.Fatalf("CountVisible = %d, %v", seen, err)
	}
}

func TestStoreSeesALeakOnATableWithoutRowLevelSecurity(t *testing.T) {
	conn := dbtest.Connect(t)
	store := NewStore(conn)
	ctx := context.Background()
	dbtest.Exec(t, conn, `CREATE TABLE public.doctor_probe_leak ("tenantId" text)`)
	t.Cleanup(func() { dbtest.Exec(t, dbtest.Connect(t), `DROP TABLE public.doctor_probe_leak`) })
	dbtest.Exec(t, conn, `GRANT SELECT ON public.doctor_probe_leak TO app_runtime`)
	dbtest.Exec(t, conn, `INSERT INTO public.doctor_probe_leak VALUES ('`+tenantB+`')`)
	if seen, err := store.CountVisible(ctx, "app_runtime", tenantA, "doctor_probe_leak", "tenantId", tenantB); err != nil || seen != 1 {
		t.Fatalf("CountVisible = %d, %v (a table without row-level security leaks, and the probe must see it)", seen, err)
	}
}

func TestStoreLeavesNoTenantSettingBehind(t *testing.T) {
	store := NewStore(dbtest.Connect(t))
	ctx := context.Background()
	for _, commit := range []bool{true, false} {
		if left, err := store.TenantSettingAfter(ctx, commit); err != nil || left != "" {
			t.Fatalf("TenantSettingAfter(commit=%t) = %q, %v", commit, left, err)
		}
	}
}

func TestStoreReportsFailures(t *testing.T) {
	conn := dbtest.Connect(t)
	store := NewStore(conn)
	ctx := context.Background()
	if _, err := store.CountVisible(ctx, "no_such_role", tenantA, "Tenant", "id", tenantB); err == nil {
		t.Fatal("CountVisible as a role that does not exist succeeded")
	}
	if _, err := store.CountVisible(ctx, "app_runtime", tenantA, "NoSuchTable", "id", tenantB); err == nil {
		t.Fatal("CountVisible on a table that does not exist succeeded")
	}
	if _, err := store.CountRows(ctx, "NoSuchTable", "id", tenantB); err == nil {
		t.Fatal("CountRows on a table that does not exist succeeded")
	}
	if _, err := store.TenantsWithRows(ctx, "NoSuchTable", "id"); err == nil {
		t.Fatal("TenantsWithRows on a table that does not exist succeeded")
	}
	if err := conn.Close(ctx); err != nil {
		t.Fatalf("close: %v", err)
	}
	if _, err := store.TenantSettingAfter(ctx, true); err == nil {
		t.Fatal("TenantSettingAfter on a closed connection succeeded")
	}
}
