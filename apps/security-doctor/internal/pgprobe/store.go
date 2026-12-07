// Package pgprobe is the active probe's database (probe.Database) over a pgx connection. Every read that binds a
// tenant runs in its own read-only transaction with transaction-local settings, so nothing outlives it.
package pgprobe

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"security-doctor/internal/probe"
)

// Store implements probe.Database over a pgx connection.
type Store struct {
	conn *pgx.Conn
}

// NewStore returns the probe's database over conn.
func NewStore(conn *pgx.Conn) *Store {
	return &Store{conn: conn}
}

var _ probe.Database = (*Store)(nil)

// tenantsWithRowsLimit is how many tenants the probe needs: two to compare.
const tenantsWithRowsLimit = 2

// probeTenant is the value the settings check binds; any non-empty text does.
const probeTenant = "security-doctor-probe"

func identifier(name string) string {
	return pgx.Identifier{name}.Sanitize()
}

// TenantsWithRows implements probe.Database.
func (p *Store) TenantsWithRows(ctx context.Context, table, column string) ([]string, error) {
	query := fmt.Sprintf(`SELECT %[2]s::text FROM public.%[1]s WHERE %[2]s IS NOT NULL GROUP BY %[2]s ORDER BY count(*) DESC, %[2]s LIMIT %[3]d`,
		identifier(table), identifier(column), tenantsWithRowsLimit)
	// pgx reports a failed Query through the rows, so CollectRows returns it (pgx's documented idiom).
	rows, _ := p.conn.Query(ctx, query)
	tenants, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("read tenants: %w", err)
	}
	return tenants, nil
}

// CountRows implements Database.
func (p *Store) CountRows(ctx context.Context, table, column, tenant string) (int64, error) {
	var count int64
	query := fmt.Sprintf(`SELECT count(*) FROM public.%s WHERE %s = $1`, identifier(table), identifier(column))
	if err := p.conn.QueryRow(ctx, query, tenant).Scan(&count); err != nil {
		return 0, fmt.Errorf("count rows: %w", err)
	}
	return count, nil
}

// bindSQL switches to the role and binds the tenant, transaction-locally, as the API's tenant transaction does.
const bindSQL = "SELECT set_config('role', $1, true), set_config('app.rls_bypass', 'false', true), set_config('app.current_tenant_id', $2, true), set_config('app.current_user_id', '', true)"

// CountVisible implements Database. It runs in a read-only transaction; its settings are transaction-local, so
// nothing outlives it.
func (p *Store) CountVisible(ctx context.Context, role, boundTenant, table, column, tenant string) (int64, error) {
	var count int64
	query := fmt.Sprintf(`SELECT count(*) FROM public.%s WHERE %s = $1`, identifier(table), identifier(column))
	err := pgx.BeginTxFunc(ctx, p.conn, pgx.TxOptions{AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, bindSQL, role, boundTenant); err != nil {
			return fmt.Errorf("switch to %s bound to a tenant: %w", role, err)
		}
		return tx.QueryRow(ctx, query, tenant).Scan(&count)
	})
	if err != nil {
		return 0, fmt.Errorf("count visible rows: %w", err)
	}
	return count, nil
}

// TenantSettingAfter implements Database. One round trip of four statements (simple protocol): bind a tenant in a
// transaction, end it, then read what the session's setting still holds.
func (p *Store) TenantSettingAfter(ctx context.Context, commit bool) (string, error) {
	end := "ROLLBACK"
	if commit {
		end = "COMMIT"
	}
	script := "BEGIN; SELECT set_config('app.current_tenant_id', '" + probeTenant + "', true); " + end + "; SELECT coalesce(current_setting('app.current_tenant_id', true), '')"
	results, err := p.conn.PgConn().Exec(ctx, script).ReadAll()
	if err != nil {
		return "", fmt.Errorf("probe the tenant setting: %w", err)
	}
	// The last statement's one value is the setting after the transaction ended.
	left := ""
	for _, result := range results {
		for _, row := range result.Rows {
			for _, value := range row {
				left = string(value)
			}
		}
	}
	return left, nil
}
