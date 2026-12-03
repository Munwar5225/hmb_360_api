import { ScopeForbiddenException } from '../../../../shared/errors/domain.exceptions';
import type { NtbPortfolio, NtbScopeContext } from '../../domain/entities/ntb.entities';
import type { NtbRepositoryPort, NtbScopeSqlFilter } from '../ports/ntb.repository.port';

export interface ResolvedNtbAccess {
  readonly portfolio: NtbPortfolio;
  readonly segment?: 'Retail' | 'SME';
  readonly sqlScope?: NtbScopeSqlFilter;
}

export function resolveNtbAccess(params: {
  readonly asOfDate: string;
  readonly scope: NtbScopeContext;
  readonly requestedPortfolio?: NtbPortfolio;
  readonly repo: NtbRepositoryPort;
}): ResolvedNtbAccess {
  const { asOfDate, scope, requestedPortfolio, repo } = params;

  switch (scope.roleCode) {
    case 'GE_RETAIL': {
      const portfolio: NtbPortfolio = requestedPortfolio ?? 'ALL';
      const segment =
        portfolio === 'RETAIL' ? 'Retail' : portfolio === 'SME' ? 'SME' : undefined;
      return { portfolio, segment };
    }
    case 'RBH_RETAIL':
      assertPortfolioMatch(scope, requestedPortfolio, 'RETAIL');
      return { portfolio: 'RETAIL', segment: 'Retail', sqlScope: { rbh: scope.person } };
    case 'RBH_SME':
      assertPortfolioMatch(scope, requestedPortfolio, 'SME');
      return { portfolio: 'SME', segment: 'SME', sqlScope: { rbhSme: scope.person } };
    case 'AREA_HEAD':
      assertPortfolioMatch(scope, requestedPortfolio, 'RETAIL');
      return { portfolio: 'RETAIL', segment: 'Retail', sqlScope: { areaHead: scope.person } };
    case 'CLUSTER_MANAGER':
      assertPortfolioMatch(scope, requestedPortfolio, 'RETAIL');
      return {
        portfolio: 'RETAIL',
        segment: 'Retail',
        sqlScope: { clusterManager: scope.person },
      };
    case 'HUB_MANAGER':
      assertPortfolioMatch(scope, requestedPortfolio, 'SME');
      return { portfolio: 'SME', segment: 'SME', sqlScope: { hubManager: scope.person } };
    case 'BRANCH': {
      const branchSegment = repo.findBranchSegment(asOfDate, scope.person) ?? 'Retail';
      const lockedPortfolio: NtbPortfolio = branchSegment === 'SME' ? 'SME' : 'RETAIL';
      assertPortfolioMatch(scope, requestedPortfolio, lockedPortfolio);
      return {
        portfolio: lockedPortfolio,
        segment: branchSegment,
        sqlScope: { branchNameOrCode: scope.person },
      };
    }
  }
}

function assertPortfolioMatch(
  scope: NtbScopeContext,
  requested: NtbPortfolio | undefined,
  locked: NtbPortfolio,
): void {
  if (requested && requested !== locked) {
    throw new ScopeForbiddenException(
      `Role ${scope.roleCode} is restricted to the ${locked} portfolio and cannot access ${requested}.`,
    );
  }
}
