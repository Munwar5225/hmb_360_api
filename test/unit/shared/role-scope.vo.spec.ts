import { describe, expect, it } from 'vitest';
import {
  ROLE_CODES,
  UserRoleScope,
  parseChildSegment,
} from '../../../src/shared/domain/role-scope.vo';
import {
  ScopeForbiddenDomainException,
  ValidationDomainException,
} from '../../../src/shared/errors/domain.exceptions';

describe('UserRoleScope', () => {
  it('exposes all 7 canonical roles and freezes instances', () => {
    expect(ROLE_CODES).toEqual([
      'GE_RETAIL',
      'RBH_RETAIL',
      'RBH_SME',
      'AREA_HEAD',
      'CLUSTER_MANAGER',
      'HUB_MANAGER',
      'BRANCH',
    ]);

    const ge = UserRoleScope.geRetail();
    expect(Object.isFrozen(ge)).toBe(true);
    expect(ge.isWholeBook).toBe(true);
    expect(ge.isRetailOnly).toBe(false);
    expect(ge.isSmeOnly).toBe(false);
    expect(ge.isBelowRbh).toBe(false);
    expect(ge.shareSuffix).toBe('');
  });

  it('enforces portfolio locks on resolveEopPortfolio and allows GE_RETAIL all tabs', () => {
    const ge = UserRoleScope.geRetail();
    expect(ge.resolveEopPortfolio(undefined)).toBe('ALL');
    expect(ge.resolveEopPortfolio('SME')).toBe('SME');
    expect(ge.resolveEopPortfolio('DIPLOMATIC')).toBe('DIPLOMATIC');
    expect(ge.resolveEopPortfolio('DIRECT_SALES')).toBe('DIRECT_SALES');

    const rbhRetail = UserRoleScope.fromRaw('RBH_RETAIL', 'Syed Shehryar Ali Zaidi');
    expect(rbhRetail.resolveEopPortfolio(undefined)).toBe('RETAIL');
    expect(rbhRetail.resolveEopPortfolio('RETAIL')).toBe('RETAIL');
    expect(() => rbhRetail.resolveEopPortfolio('SME')).toThrow(ScopeForbiddenDomainException);
    expect(() => rbhRetail.resolveEopPortfolio('ALL')).toThrow(ScopeForbiddenDomainException);

    const rbhSme = UserRoleScope.fromRaw('RBH_SME', 'Nouman Mughal');
    expect(rbhSme.resolveEopPortfolio(undefined)).toBe('SME');
    expect(rbhSme.resolveEopPortfolio('SME')).toBe('SME');
    expect(() => rbhSme.resolveEopPortfolio('RETAIL')).toThrow(ScopeForbiddenDomainException);
  });

  it('computes accurate EOP start depths for Retail (4-level) and SME (3-level) chains', () => {
    expect(UserRoleScope.fromRaw('GE_RETAIL').eopStartDepth('RETAIL')).toBe(0);
    expect(UserRoleScope.fromRaw('RBH_RETAIL').eopStartDepth('RETAIL')).toBe(1);
    expect(UserRoleScope.fromRaw('AREA_HEAD').eopStartDepth('RETAIL')).toBe(2);
    expect(UserRoleScope.fromRaw('CLUSTER_MANAGER').eopStartDepth('RETAIL')).toBe(3);
    expect(UserRoleScope.fromRaw('BRANCH').eopStartDepth('RETAIL')).toBe(3);

    expect(UserRoleScope.fromRaw('GE_RETAIL').eopStartDepth('SME')).toBe(0);
    expect(UserRoleScope.fromRaw('RBH_SME').eopStartDepth('SME')).toBe(1);
    expect(UserRoleScope.fromRaw('HUB_MANAGER').eopStartDepth('SME')).toBe(2);
    expect(UserRoleScope.fromRaw('BRANCH').eopStartDepth('SME')).toBe(2);
  });

  it('computes isBelowRbh, shareSuffix, and showsWholeBookNtbFigures accurately', () => {
    const ge = UserRoleScope.geRetail();
    expect(ge.showsWholeBookNtbFigures({ pathLength: 0, stream: 'BOTH' })).toBe(true);
    expect(ge.showsWholeBookNtbFigures({ pathLength: 1, stream: 'BOTH' })).toBe(false);
    expect(ge.showsWholeBookNtbFigures({ pathLength: 0, stream: 'ISLAMIC' })).toBe(false);

    const rbh = UserRoleScope.fromRaw('RBH_RETAIL', 'Wasif Tanwir');
    expect(rbh.isBelowRbh).toBe(false);
    expect(rbh.shareSuffix).toBe(' · Wasif Tanwir\u2019s share');
    expect(rbh.showsWholeBookNtbFigures({ pathLength: 0, stream: 'BOTH' })).toBe(false);

    const areaHead = UserRoleScope.fromRaw('AREA_HEAD', 'Soorat Khan');
    expect(areaHead.isBelowRbh).toBe(true);
    expect(areaHead.isRetailOnly).toBe(true);

    const hubMgr = UserRoleScope.fromRaw('HUB_MANAGER', 'Tariq Mehmood');
    expect(hubMgr.isBelowRbh).toBe(true);
    expect(hubMgr.isSmeOnly).toBe(true);
  });

  it('validates child segments cleanly via parseChildSegment', () => {
    expect(parseChildSegment('retail')).toBe('RETAIL');
    expect(parseChildSegment(' SME ')).toBe('SME');
    expect(() => parseChildSegment('DIPLOMATIC')).toThrow(ValidationDomainException);
  });
});
