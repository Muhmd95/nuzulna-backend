# Shared Domain Errors

This directory contains the framework-agnostic domain error primitives.

## Principles

1. **Framework-Agnostic**: This module never imports `@nestjs/*` or HTTP libraries (`express`, `fastify`). Domain services and business logic throw `DomainError` without coupling to HTTP protocols.
2. **Category-Based Status Mapping**: The HTTP presentation layer (`GlobalExceptionFilter`) maps domain error categories to standard HTTP status codes:
   - `'NOT_FOUND'` $\rightarrow$ `404 Not Found`
   - `'VALIDATION'` $\rightarrow$ `400 Bad Request`
   - `'CONFLICT'` $\rightarrow$ `409 Conflict`
   - `'UNAUTHORIZED'` $\rightarrow$ `401 Unauthorized`
   - `'FORBIDDEN'` $\rightarrow$ `403 Forbidden`
   - `'INTERNAL'` $\rightarrow$ `500 Internal Server Error`

---

## How to Use & Add Errors

### Option 1: Generic Static Helpers (Recommended for most cases)

To avoid creating dozens of redundant error files, use the static factory methods directly in your service:

```typescript
import { DomainError } from '../../../shared/errors/index.js';

// Entity not found
throw DomainError.notFound('PROPERTY_NOT_FOUND', 'Apartment with specified ID does not exist', { apartmentId });

// Conflict / concurrency lock
throw DomainError.conflict('CAPACITY_EXCEEDED', 'Requested dates conflict with existing confirmed reservation', { listingId, requestedDates });

// Validation / business rule violation
throw DomainError.validation('INVALID_DATE_RANGE', 'End date must be after start date');

// Forbidden / authorization rule
throw DomainError.forbidden('TENANT_NOT_OCCUPANT', 'Only current tenants may submit maintenance requests', { userId, contractId });
```

### Option 2: Specialized Subclasses (When domain type-checking is required)

If your domain layer benefits from explicit `instanceof` checks (e.g. in domain event handlers or specific retry loops), extend `DomainError`:

```typescript
import { DomainError } from '../../../shared/errors/index.js';

export class PropertyNotFoundError extends DomainError {
  constructor(apartmentId: string) {
    super({
      code: 'PROPERTY_NOT_FOUND',
      message: `Apartment '${apartmentId}' was not found`,
      category: 'NOT_FOUND',
      metadata: { apartmentId },
    });
  }
}
```
