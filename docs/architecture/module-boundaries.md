# Module boundaries

## Allowed dependencies

An arrow means the caller may use the destination's public interface.

```text
Identity    -> no other business modules
Properties  -> Identity
Rentals     -> Properties, Identity
Discovery   -> Properties, Rentals, Identity
Viewings    -> Properties, Identity
Reviews     -> Rentals, Identity
```

These are permissions, not required injections. Initial facades have no business
methods or cross-module dependencies.

## Allowed imports

- Destination root `*.module.ts` for exported Nest providers.
- Destination root `*.facade.ts` for its callable entry point.
- Contracts under the destination's `public/` directory.

Cross-module imports into `internal/` are forbidden. Sibling internal features may
coordinate through deliberate Nest imports/exports. They should not import their
parent module to reach a sibling.

Nest exports determine injection visibility; TypeScript imports determine source
visibility. Importing a class does not register a provider.

## Data ownership

Only the owning business module writes its records. Repositories are internal.
Cross-module foreign keys and reporting reads may be introduced after deliberate
ERD review. Sharing PostgreSQL does not make all tables a public API.

## Automated checks and limits

`npm run test:architecture` parses static imports, re-exports, literal dynamic
imports, and import types. It checks allowed directions, internal access, and
cycles. Platform/shared code cannot import business modules. Non-literal dynamic
loads are rejected because their destination cannot be checked statically.

Use relative imports for project code. Add explicit resolver support before
introducing source aliases. Runtime tokens, SQL access, public types that leak
internals, and runtime discovery still require review; these checks are not a
complete proof of architectural or security correctness.
