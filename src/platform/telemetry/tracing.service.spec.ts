import { TracingService } from './tracing.service.js';

describe('TracingService', () => {
  const service = new TracingService();

  it('executes function inside withSpan and returns result', async () => {
    const result = await service.withSpan('test-operation', (span) => {
      expect(span).toBeDefined();
      return 42;
    });
    expect(result).toBe(42);
  });

  it('records exception and re-throws when withSpan throws', async () => {
    await expect(
      service.withSpan('failing-operation', () => {
        throw new Error('Operation failed');
      }),
    ).rejects.toThrow('Operation failed');
  });

  it('retrieves a named tracer', () => {
    const tracer = service.getTracer('custom-tracer');
    expect(tracer).toBeDefined();
  });

  it('safely handles spans when no active context is registered', () => {
    expect(service.getCurrentSpan()).toBeUndefined();
    expect(service.activeTraceId).toBeUndefined();
    expect(service.activeSpanId).toBeUndefined();
    expect(() =>
      service.setAttributes({ 'custom.attr': 'value' }),
    ).not.toThrow();
  });
});
