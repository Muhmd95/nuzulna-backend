import path from 'node:path';
import ts from 'typescript';

export interface SourceFile {
  readonly filename: string;
  readonly content: string;
}

export const allowedDependencies: Readonly<Record<string, readonly string[]>> =
  {
    identity: [],
    operations: ['identity'],
    properties: ['identity', 'operations'],
    rentals: ['properties', 'identity', 'operations'],
    viewings: ['rentals', 'properties', 'operations', 'identity'],
    discovery: ['properties', 'rentals', 'identity'],
    reviews: ['rentals', 'properties', 'identity'],
    communication: ['identity', 'operations'],
    maintenance: ['rentals', 'operations', 'identity'],
    admin: [
      'identity',
      'operations',
      'properties',
      'rentals',
      'viewings',
      'discovery',
      'reviews',
    ],
  };

function moduleName(filename: string, sourceRoot: string): string | undefined {
  const parts = path.relative(sourceRoot, filename).split(path.sep);
  return parts[0] === 'modules' ? parts[1] : undefined;
}

function importsIn(file: SourceFile): string[] {
  const result: string[] = [];
  const source = ts.createSourceFile(
    file.filename,
    file.content,
    ts.ScriptTarget.Latest,
    true,
  );
  function visit(node: ts.Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      result.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      const argument = node.arguments[0];
      result.push(
        argument && ts.isStringLiteral(argument)
          ? argument.text
          : '<non-literal-module-load>',
      );
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      result.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return result;
}

export function analyzeBoundaries(
  files: readonly SourceFile[],
  sourceRoot: string,
) {
  const violations: string[] = [];
  const dependencies = new Map<string, Set<string>>();
  for (const file of files) {
    const origin = moduleName(file.filename, sourceRoot);
    for (const specifier of importsIn(file)) {
      if (specifier === '<non-literal-module-load>') {
        violations.push(
          `${file.filename}: non-literal module loading bypasses boundary checks`,
        );
        continue;
      }
      if (!specifier.startsWith('.')) {
        if (specifier.startsWith('src/') || specifier.startsWith('@/')) {
          violations.push(
            `${file.filename}: source aliases need explicit boundary resolution`,
          );
        }
        continue;
      }
      const target = path
        .resolve(path.dirname(file.filename), specifier)
        .replace(/\.js$/, '.ts');
      const destination = moduleName(target, sourceRoot);
      if (!destination || origin === destination) continue;
      if (!origin) {
        const relative = path.relative(sourceRoot, file.filename);
        if (
          relative.startsWith(`platform${path.sep}`) ||
          relative.startsWith(`shared${path.sep}`)
        ) {
          violations.push(
            `${relative}: technical code cannot depend on business modules`,
          );
        }
        continue;
      }

      const edges = dependencies.get(origin) ?? new Set<string>();
      edges.add(destination);
      dependencies.set(origin, edges);
      if (!(allowedDependencies[origin] ?? []).includes(destination)) {
        violations.push(
          `${origin} -> ${destination}: dependency is not allowed`,
        );
      }
      const relativeTarget = path.relative(
        path.join(sourceRoot, 'modules', destination),
        target,
      );
      const exposed =
        relativeTarget === `${destination}.module.ts` ||
        relativeTarget === `${destination}.facade.ts` ||
        relativeTarget.startsWith(`public${path.sep}`);
      if (!exposed)
        violations.push(
          `${origin} -> ${relativeTarget}: internal import is forbidden`,
        );
    }
  }
  return { violations, dependencies };
}

export function findCycles(
  dependencies: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const visited = new Set<string>();
  const active: string[] = [];
  const cycles: string[] = [];
  function visit(name: string): void {
    const cycleStart = active.indexOf(name);
    if (cycleStart !== -1) {
      cycles.push([...active.slice(cycleStart), name].join(' -> '));
      return;
    }
    if (visited.has(name)) return;
    active.push(name);
    for (const dependency of dependencies.get(name) ?? []) visit(dependency);
    active.pop();
    visited.add(name);
  }
  for (const name of dependencies.keys()) visit(name);
  return cycles;
}
