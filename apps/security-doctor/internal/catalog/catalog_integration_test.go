//go:build integration

package catalog

import (
	"context"
	"slices"
	"testing"

	"security-doctor/internal/checks"
	"security-doctor/internal/dbtest"
)

var applicationRoles = []string{"app_runtime", "app_enumerator", "app_retention", "app_erasure", "analytics_consumer", "app_backup"}

func TestReaderOnAHealthyDatabase(t *testing.T) {
	conn := dbtest.Connect(t)
	reader := New(conn)
	ctx := context.Background()

	if memberships, err := reader.Memberships(ctx, applicationRoles); err != nil || len(memberships) != 0 {
		t.Fatalf("Memberships = %+v, %v", memberships, err)
	}
	if owners, err := reader.TableOwners(ctx, applicationRoles); err != nil || len(owners) != 0 {
		t.Fatalf("TableOwners = %+v, %v", owners, err)
	}
	grants, err := reader.Grants(ctx, applicationRoles)
	if err != nil || !slices.Contains(grants, checks.Grant{Table: "Reward", Role: "app_runtime", Privilege: "SELECT"}) {
		t.Fatalf("Grants = %d rows, %v", len(grants), err)
	}
	policies, err := reader.Policies(ctx, []string{"Reward"})
	boundary := slices.IndexFunc(policies, func(policy checks.Policy) bool { return policy.Name == "reward_tenant_boundary" })
	if err != nil || boundary < 0 {
		t.Fatalf("Policies = %+v, %v", policies, err)
	}
	if found := policies[boundary]; !found.Restrictive || found.Command != "ALL" || !slices.Equal(found.Roles, []string{"app_runtime"}) || found.Using != found.WithCheck {
		t.Fatalf("boundary = %+v", found)
	}
	indexed, err := reader.TablesWithLeadingIndex(ctx, []string{"Reward", "InAppNotification"}, "tenantId")
	if err != nil || !slices.Equal(indexed, []string{"InAppNotification", "Reward"}) {
		t.Fatalf("TablesWithLeadingIndex = %v, %v", indexed, err)
	}
	if login, err := reader.Login(ctx, "no_such_login_role"); err != nil || login.Exists {
		t.Fatalf("Login = %+v, %v", login, err)
	}
}

func TestReaderSeesEveryBreakage(t *testing.T) {
	conn := dbtest.Connect(t)
	reader := New(conn)
	ctx := context.Background()
	dbtest.InRolledBackTransaction(t, conn, func() {
		dbtest.Exec(t, conn, "CREATE ROLE doctor_test_super SUPERUSER BYPASSRLS NOLOGIN")
		dbtest.Exec(t, conn, "GRANT doctor_test_super TO app_retention")
		dbtest.Exec(t, conn, `GRANT TRUNCATE ON public."Reward" TO app_runtime`)
		dbtest.Exec(t, conn, `ALTER TABLE public."RewardImage" OWNER TO app_erasure`)
		dbtest.Exec(t, conn, `DROP INDEX public."InAppNotification_tenantId_idx"`)
		dbtest.Exec(t, conn, "CREATE ROLE app_pooled_login LOGIN NOINHERIT")
		dbtest.Exec(t, conn, "GRANT app_runtime TO app_pooled_login")
		dbtest.Exec(t, conn, "ALTER ROLE app_pooled_login SET role = 'app_runtime'")

		memberships, err := reader.Memberships(ctx, applicationRoles)
		want := []checks.Membership{{Role: "app_retention", Reached: "doctor_test_super", IsSuperuser: true, BypassesRLS: true, OwnsTables: false}}
		if err != nil || !slices.Equal(memberships, want) {
			t.Fatalf("Memberships = %+v, %v", memberships, err)
		}
		if owners, err := reader.TableOwners(ctx, applicationRoles); err != nil || !slices.Equal(owners, []checks.TableOwner{{Table: "RewardImage", Owner: "app_erasure"}}) {
			t.Fatalf("TableOwners = %+v, %v", owners, err)
		}
		grants, err := reader.Grants(ctx, applicationRoles)
		if err != nil || !slices.Contains(grants, checks.Grant{Table: "Reward", Role: "app_runtime", Privilege: "TRUNCATE"}) {
			t.Fatalf("Grants lacks the TRUNCATE: %v", err)
		}
		if indexed, err := reader.TablesWithLeadingIndex(ctx, []string{"InAppNotification"}, "tenantId"); err != nil || len(indexed) != 0 {
			t.Fatalf("TablesWithLeadingIndex = %v, %v", indexed, err)
		}
		login, err := reader.Login(ctx, "app_pooled_login")
		if err != nil || !login.Exists || login.Inherits || login.DefaultRole != "app_runtime" || !slices.Equal(login.MemberOf, []string{"app_runtime"}) {
			t.Fatalf("Login = %+v, %v", login, err)
		}
	})
}

func TestReaderReportsAClosedConnection(t *testing.T) {
	conn := dbtest.Connect(t)
	reader := New(conn)
	ctx := context.Background()
	if err := conn.Close(ctx); err != nil {
		t.Fatalf("close: %v", err)
	}
	if _, err := reader.Memberships(ctx, applicationRoles); err == nil {
		t.Fatal("Memberships on a closed connection succeeded")
	}
	if _, err := reader.TablesWithLeadingIndex(ctx, nil, "tenantId"); err == nil {
		t.Fatal("TablesWithLeadingIndex on a closed connection succeeded")
	}
	if _, err := reader.Login(ctx, "app_pooled_login"); err == nil {
		t.Fatal("Login on a closed connection succeeded")
	}
}

func TestReaderReportsAFailedStatement(t *testing.T) {
	conn := dbtest.Connect(t)
	reader := New(conn)
	ctx := context.Background()
	dbtest.InRolledBackTransaction(t, conn, func() {
		// An aborted transaction refuses every further statement: each read must return that error.
		if _, err := conn.Exec(ctx, "SELECT 1 / 0"); err == nil {
			t.Fatal("division by zero succeeded")
		}
		if _, err := reader.Grants(ctx, applicationRoles); err == nil {
			t.Fatal("Grants in an aborted transaction succeeded")
		}
		if _, err := reader.TablesWithLeadingIndex(ctx, nil, "tenantId"); err == nil {
			t.Fatal("TablesWithLeadingIndex in an aborted transaction succeeded")
		}
		if _, err := reader.Login(ctx, "app_pooled_login"); err == nil {
			t.Fatal("Login in an aborted transaction succeeded")
		}
	})
}
