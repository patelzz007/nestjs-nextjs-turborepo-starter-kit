// Package manifest reads prisma/rls/manifest.json, which `db:generate-security` writes from the TypeScript
// declarations in apps/api/prisma/security. The doctor never re-declares a role, privilege or policy: this file
// is what "correct" means.
package manifest

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
)

// SupportedVersion is the manifest version this doctor understands.
const SupportedVersion = 1

// WithheldPrivilege lists the privileges the runtime role must not hold on one table.
type WithheldPrivilege struct {
	Table      string   `json:"table"`
	Privileges []string `json:"privileges"`
}

// TenantTable is one tenant table and its RESTRICTIVE boundary policy.
type TenantTable struct {
	Table                string `json:"table"`
	Column               string `json:"column"`
	Mode                 string `json:"mode"`
	Policy               string `json:"policy"`
	Role                 string `json:"role"`
	Condition            string `json:"condition"`
	RequiresLeadingIndex bool   `json:"requiresLeadingIndex"`
}

// PooledLogin is the optional transaction-pooler login and what it must look like.
type PooledLogin struct {
	Role        string `json:"role"`
	MemberOf    string `json:"memberOf"`
	DefaultRole string `json:"defaultRole"`
}

// Manifest is the whole file.
type Manifest struct {
	Version                  int                 `json:"version"`
	GeneratedBy              string              `json:"generatedBy"`
	Roles                    []string            `json:"roles"`
	RuntimeRole              string              `json:"runtimeRole"`
	UnfilteredPrivileges     []string            `json:"unfilteredPrivileges"`
	WithheldPrivileges       []WithheldPrivilege `json:"withheldPrivileges"`
	TenantTables             []TenantTable       `json:"tenantTables"`
	TenantBoundaryExemptions []string            `json:"tenantBoundaryExemptions"`
	PooledLogin              PooledLogin         `json:"pooledLogin"`
}

// ErrInvalid wraps every reason a manifest is refused.
var ErrInvalid = errors.New("invalid security manifest")

// Parse reads and validates a manifest. It refuses an unknown version or field, and a manifest without roles
// or tenant tables: a doctor that checked nothing would report a healthy database.
func Parse(reader io.Reader) (Manifest, error) {
	decoder := json.NewDecoder(reader)
	decoder.DisallowUnknownFields()
	var parsed Manifest
	if err := decoder.Decode(&parsed); err != nil {
		return Manifest{}, fmt.Errorf("%w: %w", ErrInvalid, err)
	}
	if parsed.Version != SupportedVersion {
		return Manifest{}, fmt.Errorf("%w: version %d, this doctor reads version %d (rebuild the doctor)", ErrInvalid, parsed.Version, SupportedVersion)
	}
	if len(parsed.Roles) == 0 || parsed.RuntimeRole == "" {
		return Manifest{}, fmt.Errorf("%w: no roles declared", ErrInvalid)
	}
	if len(parsed.TenantTables) == 0 {
		return Manifest{}, fmt.Errorf("%w: no tenant tables declared", ErrInvalid)
	}
	return parsed, nil
}

// Load reads the manifest at path.
func Load(path string) (Manifest, error) {
	file, err := os.Open(path)
	if err != nil {
		return Manifest{}, fmt.Errorf("open manifest: %w", err)
	}
	defer func() { _ = file.Close() }()
	return Parse(file)
}

// TenantTableNames lists the tenant tables in manifest order.
func (m Manifest) TenantTableNames() []string {
	names := make([]string, 0, len(m.TenantTables))
	for _, table := range m.TenantTables {
		names = append(names, table.Table)
	}
	return names
}
