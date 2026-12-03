import { describe, expect, it } from 'vitest';
import { AcceptAnyTokenStrategy } from '../../../../src/core/auth/strategies/accept-any-token.strategy';
import {
  UnauthorizedDomainException,
  ValidationDomainException,
} from '../../../../src/shared/errors/domain.exceptions';

describe('AcceptAnyTokenStrategy', () => {
  it('accepts any non-empty external token and defaults to GE_RETAIL whole-book scope', () => {
    const strategy = new AcceptAnyTokenStrategy(true);
    const scope = strategy.verify({ token: 'ext-login-server-opaque-token-123' });

    expect(scope.role).toBe('GE_RETAIL');
    expect(scope.isWholeBook).toBe(true);
    expect(scope.lockedPortfolio).toBeNull();
    expect(scope.personName).toBe('Head Office');
    expect(scope.token).toBe('ext-login-server-opaque-token-123');
  });

  it('rejects empty, whitespace-only, or control-character tokens with 401', () => {
    const strategy = new AcceptAnyTokenStrategy(true);

    expect(() => strategy.verify({ token: '' })).toThrow(UnauthorizedDomainException);
    expect(() => strategy.verify({ token: '   \t ' })).toThrow(UnauthorizedDomainException);
    expect(() => strategy.verify({ token: 'abc\r\nX-Injected: 1' })).toThrow(
      UnauthorizedDomainException,
    );
  });

  it('resolves all 7 canonical roles and Flutter aliases with expected defaults', () => {
    const strategy = new AcceptAnyTokenStrategy(true);

    const cases: Array<[string, string, string, 'RETAIL' | 'SME' | null]> = [
      ['GE_RETAIL', 'GE_RETAIL', 'Head Office', null],
      ['ge', 'GE_RETAIL', 'Head Office', null],
      ['RBH_RETAIL', 'RBH_RETAIL', 'Wasif Tanwir', 'RETAIL'],
      ['rbh-retail', 'RBH_RETAIL', 'Wasif Tanwir', 'RETAIL'],
      ['RBH_SME', 'RBH_SME', 'Nouman Mughal', 'SME'],
      ['AREA_HEAD', 'AREA_HEAD', 'Soorat Khan', 'RETAIL'],
      ['ah', 'AREA_HEAD', 'Soorat Khan', 'RETAIL'],
      ['CLUSTER_MANAGER', 'CLUSTER_MANAGER', 'Muhammad Aamir Meraj', 'RETAIL'],
      ['cm', 'CLUSTER_MANAGER', 'Muhammad Aamir Meraj', 'RETAIL'],
      ['HUB_MANAGER', 'HUB_MANAGER', 'Tariq Mehmood', 'SME'],
      ['hm', 'HUB_MANAGER', 'Tariq Mehmood', 'SME'],
      ['BRANCH', 'BRANCH', 'IBB - Quetta', null],
    ];

    for (const [rawRole, expectedRole, expectedPerson, expectedPortfolio] of cases) {
      const scope = strategy.verify({ token: 'any-token', devRoleHeader: rawRole });
      expect(scope.role).toBe(expectedRole);
      expect(scope.personName).toBe(expectedPerson);
      expect(scope.lockedPortfolio).toBe(expectedPortfolio);
    }
  });

  it('honors x-dev-person and x-dev-segment overrides for BRANCH logins', () => {
    const strategy = new AcceptAnyTokenStrategy(true);

    const smeBranch = strategy.verify({
      token: 'any-token',
      devRoleHeader: 'BRANCH',
      devPersonHeader: 'SME Hub Lahore',
      devSegmentHeader: 'SME',
    });
    expect(smeBranch.role).toBe('BRANCH');
    expect(smeBranch.personName).toBe('SME Hub Lahore');
    expect(smeBranch.lockedPortfolio).toBe('SME');
    expect(smeBranch.isSmeOnly).toBe(true);
  });

  it('rejects invalid x-dev-role, invalid x-dev-segment, and conflicting segment with 400', () => {
    const strategy = new AcceptAnyTokenStrategy(true);

    expect(() => strategy.verify({ token: 'any-token', devRoleHeader: 'SUPER_ADMIN' })).toThrow(
      ValidationDomainException,
    );

    expect(() =>
      strategy.verify({
        token: 'any-token',
        devRoleHeader: 'BRANCH',
        devSegmentHeader: 'CORPORATE',
      }),
    ).toThrow(ValidationDomainException);

    expect(() =>
      strategy.verify({
        token: 'any-token',
        devRoleHeader: 'RBH_RETAIL',
        devSegmentHeader: 'SME',
      }),
    ).toThrow(ValidationDomainException);
  });

  it('ignores all x-dev-* headers when allowDevRoleHeaders is false', () => {
    const strategy = new AcceptAnyTokenStrategy(false);
    const scope = strategy.verify({
      token: 'ext-token',
      devRoleHeader: 'RBH_SME',
      devPersonHeader: 'Nouman Mughal',
      devSegmentHeader: 'INVALID_SHOULD_BE_IGNORED',
    });

    expect(scope.role).toBe('GE_RETAIL');
    expect(scope.isWholeBook).toBe(true);
    expect(scope.personName).toBe('Head Office');
  });
});
