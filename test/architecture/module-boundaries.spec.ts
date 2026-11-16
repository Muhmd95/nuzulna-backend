import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeBoundaries, findCycles } from '../support/module-boundaries.js';

const sourceRoot = fileURLToPath(new URL('../../src/', import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(filename);
    return filename.endsWith('.ts') && !filename.endsWith('.spec.ts')
      ? [filename]
      : [];
  });
}

describe('business module boundaries', () => {
  const analysis = analyzeBoundaries(
    sourceFiles(sourceRoot).map((filename) => ({
      filename,
      content: readFileSync(filename, 'utf8'),
    })),
    sourceRoot,
  );

  it('uses only allowed dependencies and declared public interfaces', () => {
    expect(analysis.violations).toEqual([]);
  });

  it('has no cross-module dependency cycles', () => {
    expect(findCycles(analysis.dependencies)).toEqual([]);
  });

  function inspect(content: string, origin = 'reviews') {
    return analyzeBoundaries(
      [
        {
          filename: path.join(
            sourceRoot,
            'modules',
            origin,
            `${origin}.facade.ts`,
          ),
          content,
        },
      ],
      sourceRoot,
    );
  }

  it('rejects importing another module internal service', () => {
    const result = inspect(
      "import { StaysService } from '../rentals/internal/stays/stays.service.js';",
    );
    expect(result.violations).toContainEqual(
      expect.stringContaining('internal import is forbidden'),
    );
  });

  it('permits an allowed public facade import', () => {
    expect(
      inspect("import { RentalsFacade } from '../rentals/rentals.facade.js';")
        .violations,
    ).toEqual([]);
  });

  it('permits reviews importing properties facade for rating aggregation', () => {
    expect(
      inspect(
        "import { PropertiesFacade } from '../properties/properties.facade.js';",
        'reviews',
      ).violations,
    ).toEqual([]);
  });

  it('permits operations importing identity facade for staff lookup', () => {
    expect(
      inspect(
        "import { IdentityFacade } from '../identity/identity.facade.js';",
        'operations',
      ).violations,
    ).toEqual([]);
  });

  it('rejects operations importing properties (maintains lean cycle-free operations)', () => {
    const result = inspect(
      "import { PropertiesFacade } from '../properties/properties.facade.js';",
      'operations',
    );
    expect(result.violations).toContain(
      'operations -> properties: dependency is not allowed',
    );
  });

  it('rejects a dependency that would reverse property/rental ownership', () => {
    const result = inspect(
      "import { RentalsFacade } from '../rentals/rentals.facade.js';",
      'properties',
    );
    expect(result.violations).toContain(
      'properties -> rentals: dependency is not allowed',
    );
  });

  it('detects cycles in the dependency graph', () => {
    const graph = new Map([
      ['properties', new Set(['rentals'])],
      ['rentals', new Set(['properties'])],
    ]);
    expect(findCycles(graph)).toEqual(['properties -> rentals -> properties']);
  });

  it('checks dynamic imports and type imports too', () => {
    const result = inspect(
      "type Stay = import('../rentals/internal/stays/model.js').Stay; const feature = import('../rentals/internal/stays/stays.service.js');",
    );
    expect(
      result.violations.filter((message) =>
        message.includes('internal import'),
      ),
    ).toHaveLength(2);
  });

  it('rejects non-literal dynamic imports that cannot be resolved', () => {
    expect(
      inspect('const feature = import(variable);').violations,
    ).toContainEqual(expect.stringContaining('non-literal module loading'));
  });
});
