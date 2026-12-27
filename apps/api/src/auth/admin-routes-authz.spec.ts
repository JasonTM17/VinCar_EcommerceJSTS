import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const HTTP_METHOD_DECORATORS = new Set(['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head', 'Sse']);

function collectControllerFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectControllerFiles(full));
    else if (entry.name.endsWith('.controller.ts')) files.push(full);
  }
  return files;
}

function normalizeRoute(controllerPath: string, methodPath: string): string {
  return `${controllerPath}/${methodPath}`.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

function getDecorators(node: ts.Node): readonly ts.Decorator[] {
  return ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
}

function getDecoratorCall(decorator: ts.Decorator): { name: string; args: readonly ts.Expression[] } | null {
  if (!ts.isCallExpression(decorator.expression)) return null;
  if (!ts.isIdentifier(decorator.expression.expression)) return null;
  return { name: decorator.expression.expression.text, args: decorator.expression.arguments };
}

function readStringLiteral(expr: ts.Expression | undefined): string | null {
  if (!expr) return '';
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  return null;
}

function collectGuardNames(decorators: readonly ts.Decorator[]): string[] {
  const names: string[] = [];
  for (const decorator of decorators) {
    const call = getDecoratorCall(decorator);
    if (!call || call.name !== 'UseGuards') continue;
    for (const arg of call.args) {
      if (ts.isIdentifier(arg)) names.push(arg.text);
    }
  }
  return names;
}

function collectRoles(decorators: readonly ts.Decorator[]): string[] | undefined {
  for (const decorator of decorators) {
    const call = getDecoratorCall(decorator);
    if (!call || call.name !== 'Roles') continue;
    const roles: string[] = [];
    for (const arg of call.args) {
      const value = readStringLiteral(arg);
      if (value) roles.push(value);
    }
    return roles;
  }
  return undefined;
}

function collectImportedSymbols(sourceFile: ts.SourceFile): Map<string, string> {
  const imports = new Map<string, string>();
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt) || !stmt.importClause?.namedBindings) continue;
    if (!ts.isNamedImports(stmt.importClause.namedBindings)) continue;
    const specifier = readStringLiteral(stmt.moduleSpecifier);
    if (!specifier) continue;
    for (const el of stmt.importClause.namedBindings.elements) {
      imports.set(el.name.text, specifier);
    }
  }
  return imports;
}

/**
 * Structural authorization audit: parses every controller in apps/api/src via
 * TypeScript AST (avoiding runtime require side effects / ESM imports) and
 * asserts that every route under /admin is protected by BOTH AuthGuard and
 * RolesGuard (imported from auth/) with non-empty @Roles metadata that never
 * grants CUSTOMER access.
 */
describe('Admin route declarative authz coverage', () => {
  it('protects every /admin handler with AuthGuard, RolesGuard, and non-CUSTOMER @Roles', () => {
    const srcRoot = join(__dirname, '..');
    const controllerFiles = collectControllerFiles(srcRoot);
    const auditedRoutes: string[] = [];
    const violations: string[] = [];

    for (const file of controllerFiles) {
      const sourceText = readFileSync(file, 'utf8');
      const sourceFile = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const imports = collectImportedSymbols(sourceFile);

      const authGuardSrc = imports.get('AuthGuard');
      const rolesGuardSrc = imports.get('RolesGuard');
      const rolesDecSrc = imports.get('Roles');
      const hasRealAuthGuard = typeof authGuardSrc === 'string' && /(^|\/)auth\.guard$/.test(authGuardSrc);
      const hasRealRolesGuard = typeof rolesGuardSrc === 'string' && /(^|\/)roles\.guard$/.test(rolesGuardSrc);
      const hasRealRolesDec = typeof rolesDecSrc === 'string' && /(^|\/)roles\.decorator$/.test(rolesDecSrc);

      for (const stmt of sourceFile.statements) {
        if (!ts.isClassDeclaration(stmt)) continue;
        const classDecorators = getDecorators(stmt);
        const controllerCall = classDecorators
          .map(getDecoratorCall)
          .find((call) => call !== null && call.name === 'Controller');
        if (!controllerCall) continue;

        const controllerPath = readStringLiteral(controllerCall.args[0]);
        if (controllerPath === null) continue;

        const classGuards = collectGuardNames(classDecorators);
        const classRoles = collectRoles(classDecorators);
        const className = stmt.name?.text ?? '<anonymous>';

        for (const member of stmt.members) {
          if (!ts.isMethodDeclaration(member)) continue;
          const methodDecorators = getDecorators(member);
          const routeCall = methodDecorators
            .map(getDecoratorCall)
            .find((call) => call !== null && HTTP_METHOD_DECORATORS.has(call.name));
          if (!routeCall) continue;

          const methodPath = readStringLiteral(routeCall.args[0]);
          if (methodPath === null) continue;
          const fullRoute = normalizeRoute(controllerPath, methodPath);
          if (!/^admin(\/|$)/.test(fullRoute)) continue;

          const methodName = ts.isIdentifier(member.name) ? member.name.text : member.name.getText(sourceFile);
          const loc = `${relative(srcRoot, file)}#${className}.${methodName} (/${fullRoute})`;
          auditedRoutes.push(loc);

          const methodGuards = collectGuardNames(methodDecorators);
          const guards = [...classGuards, ...methodGuards];
          const roles = collectRoles(methodDecorators) ?? classRoles;

          if (!guards.includes('AuthGuard') || !hasRealAuthGuard) {
            violations.push(`${loc} is missing AuthGuard`);
          }
          if (!guards.includes('RolesGuard') || !hasRealRolesGuard) {
            violations.push(`${loc} is missing RolesGuard`);
          }
          if (!hasRealRolesDec || !Array.isArray(roles) || roles.length === 0) {
            violations.push(`${loc} is missing @Roles(...) metadata`);
          } else if (roles.includes('CUSTOMER')) {
            violations.push(`${loc} must never allow CUSTOMER`);
          }
        }
      }
    }

    // Positive control: fail loudly if discovery ever breaks or runs empty.
    expect(auditedRoutes.length).toBeGreaterThanOrEqual(70);
    expect(violations).toEqual([]);
  });
});
