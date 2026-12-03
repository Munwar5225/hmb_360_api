import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(process.cwd(), 'src');

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (entry.endsWith('.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const regex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    if (match[1]) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

describe('Hexagonal / Clean Architecture Boundaries', () => {
  it('keeps Domain layers 100% free of framework, HTTP, database, and infrastructure imports', () => {
    const domainDirs = [
      join(SRC_ROOT, 'shared', 'domain'),
      join(SRC_ROOT, 'modules', 'ntb', 'domain'),
      join(SRC_ROOT, 'modules', 'eop', 'domain'),
      join(SRC_ROOT, 'modules', 'eop-child', 'domain'),
    ];

    const forbiddenPatterns: ReadonlyArray<{ label: string; regex: RegExp }> = [
      { label: 'NestJS framework', regex: /^@nestjs\// },
      { label: 'node:sqlite driver', regex: /^node:sqlite$/ },
      { label: 'Express HTTP layer', regex: /^express(\/|$)/ },
      { label: 'dotenv config loader', regex: /^dotenv(\/|$)/ },
      { label: 'Pino logger', regex: /^(nestjs-)?pino(\/|$)/ },
      { label: 'Helmet security middleware', regex: /^helmet(\/|$)/ },
      { label: 'Infrastructure adapter', regex: /(^|\/)infrastructure(\/|$)/ },
      { label: 'Presentation layer', regex: /(^|\/)presentation(\/|$)/ },
    ];

    const violations: string[] = [];

    for (const dir of domainDirs) {
      const files = collectTsFiles(dir);
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const content = readFileSync(file, 'utf8');
        const specifiers = extractImportSpecifiers(content);
        for (const spec of specifiers) {
          for (const rule of forbiddenPatterns) {
            if (rule.regex.test(spec)) {
              violations.push(
                `${relative(SRC_ROOT, file)} imports "${spec}" (${rule.label} forbidden in Domain)`,
              );
            }
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps Application layers decoupled from Infrastructure adapters and SQLite driver', () => {
    const appDirs = [
      join(SRC_ROOT, 'modules', 'ntb', 'application'),
      join(SRC_ROOT, 'modules', 'eop', 'application'),
      join(SRC_ROOT, 'modules', 'eop-child', 'application'),
    ];

    const violations: string[] = [];

    for (const dir of appDirs) {
      const files = collectTsFiles(dir);
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const content = readFileSync(file, 'utf8');
        const specifiers = extractImportSpecifiers(content);
        for (const spec of specifiers) {
          if (/(^|\/)infrastructure(\/|$)/.test(spec) || spec === 'node:sqlite') {
            violations.push(`${relative(SRC_ROOT, file)} imports "${spec}"`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('declares @HttpCode(HttpStatus.OK) on every @Post() handler so Flutter ApiService never receives 201', () => {
    const controllerFiles = [
      join(SRC_ROOT, 'modules', 'ntb', 'presentation', 'controllers', 'ntb.controller.ts'),
      join(SRC_ROOT, 'modules', 'eop', 'presentation', 'controllers', 'eop.controller.ts'),
      join(
        SRC_ROOT,
        'modules',
        'eop-child',
        'presentation',
        'controllers',
        'eop-child.controller.ts',
      ),
    ];

    let totalPostRoutes = 0;

    for (const file of controllerFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*@Post\(/.test(line)) {
          totalPostRoutes += 1;
          const windowLines = lines.slice(Math.max(0, idx - 2), Math.min(lines.length, idx + 4));
          const hasHttp200 = windowLines.some((l) => /@HttpCode\(\s*HttpStatus\.OK\s*\)/.test(l));
          expect(
            hasHttp200,
            `${relative(SRC_ROOT, file)}:${idx + 1} (${line.trim()}) is missing @HttpCode(HttpStatus.OK)`,
          ).toBe(true);
        }
      });
    }

    // Exact 6 POST reporting routes: ntb/filter, eop/filter, and 4 eop/child/* endpoints.
    expect(totalPostRoutes).toBe(6);
  });
});
