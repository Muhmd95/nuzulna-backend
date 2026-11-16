# HTTP Exception Filters

Global error normalization layer for the Nuzulna backend application.

## Overview

`GlobalExceptionFilter` intercepts all thrown exceptions and standardizes them into a consistent JSON response:

```json
{
  "statusCode": 404,
  "errorCode": "PROPERTY_NOT_FOUND",
  "message": "Apartment 'apt-123' was not found",
  "details": { "apartmentId": "apt-123" },
  "timestamp": "2026-11-16T15:00:00.000Z",
  "path": "/api/v1/properties/apartments/apt-123",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

## Handled Exceptions

1. **`ZodValidationException`** (Status `400`): Returns `errorCode: "VALIDATION_ERROR"` with structured field-level issues.
2. **`DomainError`** (Status `400`–`500`): Maps the domain error category (`NOT_FOUND` $\rightarrow$ 404, `CONFLICT` $\rightarrow$ 409, `VALIDATION` $\rightarrow$ 400, `FORBIDDEN` $\rightarrow$ 403, `UNAUTHORIZED` $\rightarrow$ 401, `INTERNAL` $\rightarrow$ 500) and preserves `code` and `metadata`.
3. **`HttpException`** (Status per exception): Standard NestJS HTTP exceptions.
4. **Unhandled / Unknown Errors** (Status `500`): Logs the complete error and stack trace via Pino Logger with trace correlation; returns safe `"Internal server error"` without leaking internals in production.
