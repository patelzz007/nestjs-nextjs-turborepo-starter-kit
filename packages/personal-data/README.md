# `@kit/personal-data`

Personal-data export and erasure ("download my data" and "erase my account"). Every module registers its exporter, its eraser and its erasure blockers into two registries, and the module that owns accounts provides the account gateway, so the privacy module carries out an export or an erasure without importing any module. Two helpers turn database rows into export JSON. Who the subject is, how access to their data is enforced (row-level security), the section-name rule and what each module erases stay in the product.

| | |
|---|---|
| **Runtime** | Node |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser bundles (it is server-only; listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/personal-data` | `PersonalDataExportRegistry<TSubject, TSection>`, `PersonalDataExporter`, `PersonalDataSectionContent`, `PersonalDataErasureRegistry<TSubject, TGateway>`, `PersonalDataEraser`, `ErasureBlocker`, `ErasureRegistryOptions`, `rowsToJson`, `epochOrNullJson` |

## Binding it

The product subclasses each registry once, fixing its own types:

```ts
@Injectable()
export class PersonalDataExportRegistry extends KitPersonalDataExportRegistry<PersonalDataSubject, PersonalDataSectionName> {
	public constructor() {
		super((section: string): PersonalDataSectionName => PersonalDataSectionNameSchema.parse(section));
	}
}

@Injectable()
export class PersonalDataErasureRegistry extends KitPersonalDataErasureRegistry<ErasureSubject, ErasureAccountGateway> {
	public constructor() {
		super({ missingGatewayMessage: "No erasure account gateway: IdentityModule must provide it" });
	}
}
```

| Registry | Refuses |
|---|---|
| Export | two exporters for one section; a section the product's `parseSection` rejects |
| Erasure | two erasers for one section; two blockers of one name; a second account gateway; erasure before the gateway is provided |

Both list their entries sorted by name, so archives, manifests and erasure runs have a stable order.

## Options

Passed in by the caller: the export registry's `parseSection` and the erasure registry's `missingGatewayMessage`. The package never reads `process.env`.

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Database and HTTP end-to-end tests stay in the application that uses the package.
