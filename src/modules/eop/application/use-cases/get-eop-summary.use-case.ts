import { Inject, Injectable } from '@nestjs/common';
import {
  type BankingStream,
  type EopPortfolio,
  assertValidIsoDate,
  effectiveStream,
} from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  ScopeForbiddenDomainException,
} from '../../../../shared/errors/domain.exceptions';
import { type EopSummaryResult, ZERO_BALANCE_BASE } from '../../domain/entities/eop.entities';
import { EopCalculatorDomainService } from '../../domain/services/eop-calculator.domain-service';
import {
  EOP_REPOSITORY_PORT,
  type EopRepositoryPort,
  type EopRoleAnchorResolution,
} from '../ports/eop.repository.port';

export interface GetEopSummaryCommand {
  readonly scope: UserRoleScope;
  readonly asOfDate?: string;
  readonly rbhType?: EopPortfolio;
  readonly stream?: BankingStream;
}

@Injectable()
export class GetEopSummaryUseCase {
  constructor(
    @Inject(EOP_REPOSITORY_PORT)
    private readonly repository: EopRepositoryPort,
    private readonly calculator: EopCalculatorDomainService,
  ) {}

  async execute(command: GetEopSummaryCommand): Promise<EopSummaryResult> {
    const validatedDate = command.asOfDate
      ? assertValidIsoDate(command.asOfDate, 'as_of_date')
      : undefined;

    const anchor = await this.repository.resolveRoleAnchor(command.scope);
    const portfolio = this.resolvePortfolio(command.scope, anchor, command.rbhType);
    const stream = effectiveStream(portfolio, command.stream ?? 'BOTH');

    const snapshot = await this.repository.resolveSnapshot(validatedDate);
    if (!snapshot) {
      throw new EntityNotFoundDomainException(
        validatedDate
          ? `No EOP snapshot available on or before ${validatedDate}.`
          : 'No EOP snapshot is available in the database.',
        { as_of_date: validatedDate ?? null },
      );
    }

    if (!command.scope.isWholeBook && !anchor.found) {
      return this.calculator.buildSummaryResult({
        snapshot,
        portfolio,
        raw: {
          branchCount: 0,
          books: {
            CA: ZERO_BALANCE_BASE,
            SA: ZERO_BALANCE_BASE,
            HCS: ZERO_BALANCE_BASE,
            TD: ZERO_BALANCE_BASE,
          },
        },
      });
    }

    const raw = await this.repository.getSummaryAggregates({
      asOfDate: snapshot.asOfDate,
      portfolio,
      stream,
      ...this.scopeFilterForRole(command.scope, anchor),
    });

    return this.calculator.buildSummaryResult({
      snapshot,
      portfolio,
      raw,
    });
  }

  private resolvePortfolio(
    scope: UserRoleScope,
    anchor: EopRoleAnchorResolution,
    requested?: EopPortfolio,
  ): EopPortfolio {
    if (scope.role === 'BRANCH' && anchor.found && anchor.portfolio) {
      if (requested && requested !== anchor.portfolio) {
        throw new ScopeForbiddenDomainException(
          `Role ${scope.role} is restricted to the ${anchor.portfolio} portfolio and cannot access ${requested}.`,
          { role: scope.role, locked_portfolio: anchor.portfolio, requested_portfolio: requested },
        );
      }
      return anchor.portfolio;
    }
    return scope.resolveEopPortfolio(requested);
  }

  private scopeFilterForRole(
    scope: UserRoleScope,
    anchor: EopRoleAnchorResolution,
  ): {
    readonly rbhId?: string;
    readonly areaId?: string;
    readonly clusterId?: string;
    readonly branchId?: string;
  } {
    if (scope.isWholeBook) {
      return {};
    }
    switch (scope.role) {
      case 'RBH_RETAIL':
      case 'RBH_SME':
        return anchor.rbhId ? { rbhId: anchor.rbhId } : {};
      case 'AREA_HEAD':
        return {
          ...(anchor.rbhId ? { rbhId: anchor.rbhId } : {}),
          ...(anchor.areaId ? { areaId: anchor.areaId } : {}),
        };
      case 'CLUSTER_MANAGER':
        return {
          ...(anchor.rbhId ? { rbhId: anchor.rbhId } : {}),
          ...(anchor.areaId ? { areaId: anchor.areaId } : {}),
          ...(anchor.clusterId ? { clusterId: anchor.clusterId } : {}),
        };
      case 'HUB_MANAGER':
        return {
          ...(anchor.rbhId ? { rbhId: anchor.rbhId } : {}),
          ...(anchor.clusterId ? { clusterId: anchor.clusterId } : {}),
        };
      case 'BRANCH':
        return anchor.branchId ? { branchId: anchor.branchId } : {};
      default:
        return {};
    }
  }
}
