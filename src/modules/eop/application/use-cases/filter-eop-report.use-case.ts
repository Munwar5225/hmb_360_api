import { Inject, Injectable } from '@nestjs/common';
import {
  type BankingStream,
  type EopAccountType,
  type EopPortfolio,
  assertValidIsoDate,
  effectiveStream,
} from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import { EntityNotFoundDomainException } from '../../../../shared/errors/domain.exceptions';
import {
  type EopFilterGroup,
  type EopFilterResult,
  type EopPortfolioExtrasAggregate,
  ZERO_BALANCE_BASE,
} from '../../domain/entities/eop.entities';
import { EopCalculatorDomainService } from '../../domain/services/eop-calculator.domain-service';
import { EopHierarchyResolverDomainService } from '../../domain/services/eop-hierarchy-resolver.domain-service';
import {
  EOP_REPOSITORY_PORT,
  type EopRepositoryPort,
  type EopScopeQuery,
} from '../ports/eop.repository.port';

export interface FilterEopReportCommand {
  readonly scope: UserRoleScope;
  readonly accountsType: EopAccountType;
  readonly asOfDate?: string;
  readonly rbhType?: EopPortfolio;
  readonly stream?: BankingStream;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly clusterId?: string;
  readonly branchId?: string;
}

const ZERO_EXTRAS: EopPortfolioExtrasAggregate = {
  matchedBranchCount: 0,
  ntbDay: 0,
  ntbMtd: 0,
  ntbYtd: 0,
  ntbTargetYtd: 0,
  caEtb: 0,
  caNtb: 0,
  caYtdEtb: 0,
  caYtdNtb: 0,
  saEtb: 0,
  saNtb: 0,
  saYtdEtb: 0,
  saYtdNtb: 0,
};

@Injectable()
export class FilterEopReportUseCase {
  constructor(
    @Inject(EOP_REPOSITORY_PORT)
    private readonly repository: EopRepositoryPort,
    private readonly hierarchyResolver: EopHierarchyResolverDomainService,
    private readonly calculator: EopCalculatorDomainService,
  ) {}

  async execute(command: FilterEopReportCommand): Promise<EopFilterResult> {
    const validatedDate = command.asOfDate
      ? assertValidIsoDate(command.asOfDate, 'as_of_date')
      : undefined;

    const [anchor, entities] = await Promise.all([
      this.repository.resolveRoleAnchor(command.scope),
      this.repository.findHierarchyEntities({
        rbhId: command.rbhId,
        areaId: command.areaId,
        clusterId: command.clusterId,
        branchId: command.branchId,
      }),
    ]);

    const plan = this.hierarchyResolver.resolve({
      scope: command.scope,
      requestedPortfolio: command.rbhType,
      requestedIds: {
        rbhId: command.rbhId,
        areaId: command.areaId,
        clusterId: command.clusterId,
        branchId: command.branchId,
      },
      anchor,
      entities,
    });

    const snapshot = await this.repository.resolveSnapshot(validatedDate);
    if (!snapshot) {
      throw new EntityNotFoundDomainException(
        validatedDate
          ? `No EOP snapshot available on or before ${validatedDate}.`
          : 'No EOP snapshot is available in the database.',
        { as_of_date: validatedDate ?? null },
      );
    }

    if (plan.emptyDueToMissingAnchor) {
      return this.calculator.buildFilterResult({
        snapshot,
        portfolio: plan.effectivePortfolio,
        accountsType: command.accountsType,
        openedNodeName: plan.openedNodeName,
        openedNodeSubtitle: plan.openedNodeSubtitle,
        isWholeBook: false,
        filters: [],
        nodeBranchCount: 0,
        nodeBalances: ZERO_BALANCE_BASE,
        listIdKey: '',
        children: [],
        childrenHaveChildren: false,
        scopedBranches: [],
        extras: ZERO_EXTRAS,
      });
    }

    const stream = effectiveStream(plan.effectivePortfolio, command.stream ?? 'BOTH');

    const nodeQuery: EopScopeQuery = {
      asOfDate: snapshot.asOfDate,
      portfolio: plan.queryPortfolio,
      stream,
      ...(plan.effectiveRbhId ? { rbhId: plan.effectiveRbhId } : {}),
      ...(plan.effectiveAreaId ? { areaId: plan.effectiveAreaId } : {}),
      ...(plan.effectiveClusterId ? { clusterId: plan.effectiveClusterId } : {}),
      ...(plan.effectiveBranchId ? { branchId: plan.effectiveBranchId } : {}),
    };

    const [nodeAgg, children, scopedBranches, extras, filters] = await Promise.all([
      this.repository.getNodeAggregate(nodeQuery, command.accountsType),
      plan.childDropdownLevel
        ? this.repository.getDirectChildren(
            nodeQuery,
            command.accountsType,
            plan.childDropdownLevel,
          )
        : Promise.resolve([]),
      this.repository.getScopedBranchPerformance(nodeQuery, command.accountsType),
      this.repository.getPortfolioExtras(nodeQuery),
      this.buildFilterGroups(plan.filterDropdownPlans),
    ]);

    return this.calculator.buildFilterResult({
      snapshot,
      portfolio: plan.effectivePortfolio,
      accountsType: command.accountsType,
      openedNodeName: plan.openedNodeName,
      openedNodeSubtitle: plan.openedNodeSubtitle,
      isWholeBook: plan.isWholeBook,
      filters,
      nodeBranchCount: nodeAgg.branchCount,
      nodeBalances: nodeAgg.balances,
      listIdKey: plan.listIdKey,
      children,
      childrenHaveChildren: plan.childrenHaveChildren,
      scopedBranches,
      extras,
    });
  }

  private async buildFilterGroups(
    plans: ReturnType<EopHierarchyResolverDomainService['resolve']>['filterDropdownPlans'],
  ): Promise<readonly EopFilterGroup[]> {
    const groups = await Promise.all(
      plans.map(async (item) => {
        const options = item.shouldPopulateOptions
          ? await this.repository.getFilterOptions(item.parentConstraints, item.level)
          : [];
        return {
          level: item.level,
          label: item.label,
          allLabel: item.allLabel,
          selectedId: item.selectedId,
          options,
        };
      }),
    );
    return groups;
  }
}
