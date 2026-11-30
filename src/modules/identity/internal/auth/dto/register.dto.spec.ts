import { describe, expect, it } from 'vitest';
import { RegisterSchema } from './register.dto.js';

describe('RegisterSchema', () => {
  it('accepts valid registration input, trims whitespace, and lowercases email', () => {
    const result = RegisterSchema.safeParse({
      user_name: '  mohamed_95  ',
      email: '  Mohamed@Example.com  ',
      password: 'Password123!',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        user_name: 'mohamed_95',
        email: 'mohamed@example.com',
        password: 'Password123!',
      });
    }
  });

  it('rejects invalid username, email, and short password', () => {
    const result = RegisterSchema.safeParse({
      user_name: 'ab',
      email: 'not-an-email',
      password: 'short',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => issue.path.join('.'));
      expect(fields).toEqual(
        expect.arrayContaining(['user_name', 'email', 'password']),
      );
    }
  });

  it('rejects usernames containing spaces', () => {
    const result = RegisterSchema.safeParse({
      user_name: 'mohamed ali',
      email: 'mohamed@example.com',
      password: 'Password123!',
    });

    expect(result.success).toBe(false);
  });
});
