// Package catalog reads the doctor's facts from PostgreSQL's catalogues with pgx. Every statement is a read;
// the doctor never writes, migrates or seeds anything.
package catalog

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"security-doctor/internal/checks"
)

// Reader implements checks.Catalog over a connection.
type Reader struct {
	conn *pgx.Conn
}

// New returns a catalogue reader over conn.
func New(conn *pgx.Conn) *Reader {
	return &Reader{conn: conn}
}

// catalogueRow is every row type the list queries return.
type catalogueRow interface {
	checks.Membership | checks.TableOwner | checks.Grant | checks.Policy
}

var _ checks.Catalog = (*Reader)(nil)

const membershipsSQL = `
WITH RECURSIVE reach(origin, member_of) AS (
	SELECT r.rolname::text, m.roleid FROM pg_catalog.pg_roles r JOIN pg_catalog.pg_auth_members m ON m.member = r.oid WHERE r.rolname = ANY($1)
	UNION
	SELECT reach.origin, m.roleid FROM reach JOIN pg_catalog.pg_auth_members m ON m.member = reach.member_of
)
SELECT reach.origin, target.rolname::text, target.rolsuper, target.rolbypassrls,
	EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relowner = target.oid)
FROM reach JOIN pg_catalog.pg_roles target ON target.oid = reach.member_of
ORDER BY 1, 2`

// Memberships implements checks.Catalog.
func (p *Reader) Memberships(ctx context.Context, roles []string) ([]checks.Membership, error) {
	return collect(ctx, p.conn, membershipsSQL, roles, func(row pgx.CollectableRow) (checks.Membership, error) {
		var membership checks.Membership
		err := row.Scan(&membership.Role, &membership.Reached, &membership.IsSuperuser, &membership.BypassesRLS, &membership.OwnsTables)
		return membership, err
	})
}

const ownersSQL = `
SELECT c.relname::text, o.rolname::text FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace JOIN pg_catalog.pg_roles o ON o.oid = c.relowner
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND o.rolname = ANY($1)
ORDER BY 1`

// TableOwners implements checks.Catalog.
func (p *Reader) TableOwners(ctx context.Context, roles []string) ([]checks.TableOwner, error) {
	return collect(ctx, p.conn, ownersSQL, roles, func(row pgx.CollectableRow) (checks.TableOwner, error) {
		var owner checks.TableOwner
		err := row.Scan(&owner.Table, &owner.Owner)
		return owner, err
	})
}

const grantsSQL = `
SELECT c.relname::text, g.rolname::text, a.privilege_type::text FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a
JOIN pg_catalog.pg_roles g ON g.oid = a.grantee
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND g.rolname = ANY($1)
ORDER BY 1, 2, 3`

// Grants implements checks.Catalog.
func (p *Reader) Grants(ctx context.Context, roles []string) ([]checks.Grant, error) {
	return collect(ctx, p.conn, grantsSQL, roles, func(row pgx.CollectableRow) (checks.Grant, error) {
		var grant checks.Grant
		err := row.Scan(&grant.Table, &grant.Role, &grant.Privilege)
		return grant, err
	})
}

const policiesSQL = `
SELECT tablename::text, policyname::text, permissive = 'RESTRICTIVE', cmd::text, roles::text[], coalesce(qual, ''), coalesce(with_check, '')
FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename = ANY($1)
ORDER BY 1, 2`

// Policies implements checks.Catalog.
func (p *Reader) Policies(ctx context.Context, tables []string) ([]checks.Policy, error) {
	return collect(ctx, p.conn, policiesSQL, tables, func(row pgx.CollectableRow) (checks.Policy, error) {
		var policy checks.Policy
		err := row.Scan(&policy.Table, &policy.Name, &policy.Restrictive, &policy.Command, &policy.Roles, &policy.Using, &policy.WithCheck)
		return policy, err
	})
}

const leadingIndexSQL = `
SELECT DISTINCT c.relname::text FROM pg_catalog.pg_index i
JOIN pg_catalog.pg_class c ON c.oid = i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = i.indkey[0]
WHERE n.nspname = 'public' AND c.relname = ANY($1) AND a.attname = $2
ORDER BY 1`

// TablesWithLeadingIndex implements checks.Catalog.
func (p *Reader) TablesWithLeadingIndex(ctx context.Context, tables []string, column string) ([]string, error) {
	// pgx reports a failed Query through the rows, so CollectRows returns it (pgx's documented idiom).
	rows, _ := p.conn.Query(ctx, leadingIndexSQL, tables, column)
	names, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("read indexes: %w", err)
	}
	return names, nil
}

const loginSQL = `
SELECT r.rolinherit,
	coalesce((SELECT array_agg(g.rolname::text ORDER BY g.rolname) FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles g ON g.oid = m.roleid WHERE m.member = r.oid), ARRAY[]::text[]),
	coalesce((SELECT substr(setting, length('role=') + 1) FROM pg_catalog.pg_db_role_setting s, unnest(s.setconfig) AS setting
		WHERE s.setrole = r.oid AND s.setdatabase IN (0, (SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database()))
			AND setting LIKE 'role=%' ORDER BY s.setdatabase DESC LIMIT 1), '')
FROM pg_catalog.pg_roles r WHERE r.rolname = $1`

// Login implements checks.Catalog.
func (p *Reader) Login(ctx context.Context, role string) (checks.LoginRole, error) {
	rows, _ := p.conn.Query(ctx, loginSQL, role)
	logins, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (checks.LoginRole, error) {
		login := checks.LoginRole{Exists: true}
		err := row.Scan(&login.Inherits, &login.MemberOf, &login.DefaultRole)
		return login, err
	})
	if err != nil {
		return checks.LoginRole{}, fmt.Errorf("read login %s: %w", role, err)
	}
	for _, login := range logins {
		return login, nil
	}
	return checks.LoginRole{}, nil
}

// collect runs a query whose one parameter is a list of names and scans every row.
func collect[T catalogueRow](ctx context.Context, conn *pgx.Conn, sql string, list []string, scan pgx.RowToFunc[T]) ([]T, error) {
	rows, _ := conn.Query(ctx, sql, list)
	values, err := pgx.CollectRows(rows, scan)
	if err != nil {
		return nil, fmt.Errorf("read catalogue: %w", err)
	}
	return values, nil
}
