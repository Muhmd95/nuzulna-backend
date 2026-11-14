# Technology Guide: TypeScript & Pure ESM (NodeNext)

## 1. What is Pure ESM?

ECMAScript Modules (ESM) is the official standard JavaScript module format. In Node.js, setting `"type": "module"` in `package.json` activates pure ESM mode.

Nuzulna Backend is configured as a **pure NodeNext ESM project**. We do not use legacy CommonJS (`require()`, `module.exports`).

---

## 2. The `.js` Import Extension Rule

Under TypeScript's `NodeNext` module resolution (`"moduleResolution": "nodenext"` in `tsconfig.json`), the TypeScript compiler outputs exact JavaScript module specifiers conforming to the Node.js ESM specification.

> [!IMPORTANT]
> **Every relative import statement in TypeScript MUST include the `.js` file extension**, even though the source file on disk is `.ts`.

### Correct:
```typescript
import { AccountsService } from './accounts.service.js';
import { envSchema } from '../configuration/env.schema.js';
```

### Incorrect (Will fail TypeScript compilation):
```typescript
import { AccountsService } from './accounts.service'; // Error TS2835: Relative import paths need an explicit extension
```

---

## 3. Strict Compiler Flags (`tsconfig.json`)

Nuzulna enforces strict TypeScript flags to eliminate common runtime errors at compile time:

| Flag | Purpose | Impact on Code |
|---|---|---|
| `strict: true` | Enables all strict type-checking flags. | Catches implicit `any`, strict null checks, and strict function types. |
| `strictPropertyInitialization: true` | Ensures class properties are assigned in the constructor. | Eliminates uninitialized class member bugs. |
| `noUncheckedIndexedAccess: true` | Array/object lookups by index/key include `undefined` in their return type. | Prevents `Cannot read properties of undefined` when accessing array elements or dictionary keys. |
| `exactOptionalPropertyTypes: true` | Differentiates between a property being omitted vs being explicitly assigned `undefined`. | Optional properties cannot be set to `undefined` unless explicitly typed `foo?: string \| undefined`. |
| `target: "ES2023"` | Compiles to modern ECMAScript standard. | Enables native async/await, optional chaining, nullish coalescing, and top-level await. |

### Practical Tip: `exactOptionalPropertyTypes`
Because `exactOptionalPropertyTypes` is enabled, you cannot pass `{ key: undefined }` to an interface where `key?: string`. Instead, conditionally spread the property:

```typescript
// Correct conditional spread:
const transport = isDev ? { target: 'pino-pretty' } : undefined;

const config = {
  level: 'info',
  ...(transport ? { transport } : {}), // Key is completely omitted if undefined!
};
```
