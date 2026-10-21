# Contributing

## Daily workflow

1. Create a short feature branch from `main`.
2. Agree the actor, permissions, request, response, and errors for the operation.
3. Implement a small controller → service → repository slice.
4. Add tests for meaningful behavior and failure cases.
5. Run `npm run check` and have a teammate review the change.
6. Update API, database, and business-rule notes when behavior changes.

Follow [Git commit conventions](COMMIT_CONVENTIONS.md) when writing commit messages.
Use `type(scope): description`, for example `feat(properties): add listing submission`.

The project starts as a local Git repository. Add a remote and your team's review
process when a hosting service is selected.

## Code conventions

- TypeScript strict mode; avoid `any` and assertions that hide errors.
- Use `.js` extensions in relative TypeScript imports because the project emits ESM.
- Controllers handle HTTP; services own business workflows; repositories access data.
- Inject dependencies through constructors. Explicit `@Inject(ClassName)` makes
  wiring visible and avoids depending on test transformers emitting type metadata.
- Export only intended facades and public contracts across business modules.
- Do not import another module's internal controllers, services, or repositories.
- Do not register another module's repository to bypass its facade.
- Preserve contract snapshots, occupancy history, and transaction correctness.
- Keep configuration secrets out of version control.

## Adding an operation

Use the existing internal module. Add runtime-validated request DTOs, a controller
handler, a service operation, and the required repository method. A complex
transaction can have its own use-case file. Do not add fake success responses
while persistence is unavailable.

No ORM, database connection, schema, login mechanism, custom exception filter,
messaging implementation, or notification system is included yet.
