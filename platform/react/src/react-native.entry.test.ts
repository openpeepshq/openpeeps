/**
 * Guard for the React Native entry graph (#2346).
 *
 * No file reachable from `src/react-native.ts` may value-import
 * `@openpeepshq/react-ui`: react-ui is a web-only library whose entry
 * side-effect-imports raw CSS, which Metro cannot transform, and which
 * crashes `Bundle React Native code and images` in every native app that
 * consumes this package's RN entry. Type-only imports are fine — Babel
 * strips them — so the guard must not fail on those.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';

const SRC_DIR = fileURLToPath(new URL('.', import.meta.url));
const RN_ENTRY = fileURLToPath(new URL('./react-native.ts', import.meta.url));
const FORBIDDEN = /^@openpeepshq\/react-ui(\/|$)/;

const resolveRelative = (
  specifier: string,
  fromFile: string,
): string | null => {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
    join(base, 'index.js'),
    join(base, 'index.jsx'),
  ];
  return candidates.find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );
};

interface Edge {
  specifier: string;
  isValue: boolean;
}

const importEdges = (file: string): Edge[] => {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const edges: Edge[] = [];
  // Babel (via metro-react-native-babel-preset) strips type-only imports:
  // `import type …` / `export type …` / imports whose bindings are all
  // explicitly marked `type`. Everything else ends up in the RN bundle.
  const isTypeOnlyImport = (clause: ts.ImportClause): boolean => {
    if (clause.isTypeOnly) return true;
    const named = clause.namedBindings;
    if (named && ts.isNamedImports(named) && clause.name === undefined) {
      return named.elements.every((element) => element.isTypeOnly);
    }
    return false;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      edges.push({
        specifier: node.moduleSpecifier.text,
        isValue: !isTypeOnlyImport(node.importClause),
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined
    ) {
      edges.push({
        specifier: node.moduleSpecifier.text,
        isValue: !node.isTypeOnly,
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const arg = node.arguments[0];
      if (arg !== undefined && ts.isStringLiteralLike(arg)) {
        edges.push({ specifier: arg.text, isValue: true });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edges;
};

describe('react-native entry import graph', () => {
  it('has no value imports of @openpeepshq/react-ui', () => {
    const leaks: string[] = [];
    const seen = new Set<string>();
    const walk = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const edge of importEdges(file)) {
        if (!edge.isValue) continue;
        if (FORBIDDEN.test(edge.specifier)) {
          leaks.push(`${relative(SRC_DIR, file)} → ${edge.specifier}`);
          continue;
        }
        if (edge.specifier.startsWith('.')) {
          const next = resolveRelative(edge.specifier, file);
          if (next) walk(next);
        }
      }
    };
    walk(RN_ENTRY);
    expect(leaks).toEqual([]);
  });
});
