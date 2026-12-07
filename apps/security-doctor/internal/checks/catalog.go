// Package checks holds the catalogue checks B.1–B.6 of the tenant isolation plan. Each check is a pure function
// from facts (read through Catalog) and the manifest to findings, so it is tested without a database.
package checks

import "context"

// Membership is a role one of the application's roles belongs to, directly or through other memberships.
type Membership struct {
	Role        string
	Reached     string
	IsSuperuser bool
	BypassesRLS bool
	OwnsTables  bool
}

// TableOwner is an application table owned by one of the application's roles.
type TableOwner struct {
	Table string
	Owner string
}

// Grant is one privilege a role holds directly on a table.
type Grant struct {
	Table     string
	Role      string
	Privilege string
}

// Policy is one row-level security policy as the catalogue stores it.
type Policy struct {
	Table       string
	Name        string
	Restrictive bool
	Command     string
	Roles       []string
	Using       string
	WithCheck   string
}

// LoginRole is what the catalogue says about a login role (B.6).
type LoginRole struct {
	Exists      bool
	Inherits    bool
	MemberOf    []string
	DefaultRole string
}

// Catalog is every fact the catalogue checks read. The pgx implementation lives in internal/catalog.
type Catalog interface {
	// Memberships lists every role each of roles reaches through pg_auth_members.
	Memberships(ctx context.Context, roles []string) ([]Membership, error)
	// TableOwners lists the public tables any of roles owns.
	TableOwners(ctx context.Context, roles []string) ([]TableOwner, error)
	// Grants lists the table privileges roles hold directly.
	Grants(ctx context.Context, roles []string) ([]Grant, error)
	// Policies lists every policy on the named tables.
	Policies(ctx context.Context, tables []string) ([]Policy, error)
	// TablesWithLeadingIndex lists which of tables have an index whose first column is column.
	TablesWithLeadingIndex(ctx context.Context, tables []string, column string) ([]string, error)
	// Login describes a login role.
	Login(ctx context.Context, role string) (LoginRole, error)
}
