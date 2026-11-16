# Module boundaries

## Allowed dependencies

An arrow means the caller may use the destination's public interface (`*.facade.ts`, `*.module.ts`, or types under `public/`).

```text
Identity      -> no other business modules
Operations    -> Identity
Properties    -> Identity, Operations
Rentals       -> Properties, Identity, Operations
Viewings      -> Rentals, Properties, Operations, Identity
Discovery     -> Properties, Rentals, Identity
Reviews       -> Rentals, Properties, Identity
Communication -> Identity, Operations
Maintenance   -> Rentals, Operations, Identity
```

Detailed explanations, contract interfaces, and entity ownership mappings are documented in [module-dependencies.md](file:///C:/Users/moham/.gemini/antigravity/worktrees/nuzulna-backend/refine_module_architecture/docs/architecture/module-dependencies.md).

These are permissions, not required injections. Initial facades have no business methods or cross-module dependencies until implemented.

## Allowed imports

- Destination root `*.module.ts` for exported Nest providers.
- Destination root `*.facade.ts` for its callable entry point.
- Contracts under the destination's `public/` directory.

Cross-module imports into `internal/` are strictly forbidden. Sibling internal features may coordinate through deliberate Nest imports/exports. They should not import their parent module to reach a sibling.

Nest exports determine injection visibility; TypeScript imports determine source visibility. Importing a class does not register a provider.

## Platform technical boundary

In accordance with strict layering:
- `platform/` and `shared/` code cannot depend on business modules.
- `Platform/notifications` owns the storage and read/query endpoints for in-app `NOTIFICATION` records.
- Business modules emit domain events via the event emitter/bus; technical code listens to these events without static dependencies on domain modules.

## Data ownership

Only the owning business module writes its records. Repositories are internal. Cross-module foreign keys and reporting reads may be introduced after deliberate ERD review. Sharing PostgreSQL does not make all tables a public API.

## Automated checks and limits

`npm run test:architecture` parses static imports, re-exports, literal dynamic imports, and import types. It checks allowed directions, internal access, and cycles. Platform/shared code cannot import business modules. Non-literal dynamic loads are rejected because their destination cannot be checked statically.

Use relative imports for project code. Add explicit resolver support before introducing source aliases. Runtime tokens, SQL access, public types that leak internals, and runtime discovery still require review; these checks are not a complete proof of architectural or security correctness.
