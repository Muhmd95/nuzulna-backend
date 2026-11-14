import { createZodDto, ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  const schema = z.object({
    username: z.string().min(3),
    age: z.coerce.number().int().min(18),
  });

  class TestDto extends createZodDto(schema) {}

  const pipe = new ZodValidationPipe();

  it('validates and transforms valid payload', () => {
    const result = pipe.transform(
      { username: 'john', age: '25' },
      { type: 'body', metatype: TestDto },
    );
    expect(result).toEqual({ username: 'john', age: 25 });
  });

  it('rejects invalid payload throwing ZodValidationException', () => {
    expect(() =>
      pipe.transform(
        { username: 'j', age: '15' },
        { type: 'body', metatype: TestDto },
      ),
    ).toThrow(ZodValidationException);
  });
});
