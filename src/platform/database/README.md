# PostgreSQL integration pending

PostgreSQL is selected. ORM, driver, connection pooling, migrations tooling, and transaction API are undecided.

This empty module opens no connection and does not claim database readiness.
Select the database access library before defining a transaction context or repository implementations.
All statements in a rental-confirmation transaction must use the same transaction context/connection.
Do not simulate production transactions with no-op wrappers.
