import { readFileSync } from 'node:fs';
import ts from 'typescript';

/**
 * Transpile a TypeScript module to CommonJS and evaluate it with a stubbed
 * require, returning its exports.
 */
export function loadTsModule(filename, localRequire) {
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  // Evaluates the local TypeScript source transpiled above, not user input.
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports); // NOSONAR
  return module.exports;
}
