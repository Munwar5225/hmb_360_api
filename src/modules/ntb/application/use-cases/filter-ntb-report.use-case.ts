import { Inject, Injectable } from '@nestjs/common';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenException,
} from '../../../../shared/errors/domain.exceptions';
import type {
  NtbFilterResult,
  NtbHierarchyIds,
  NtbIdKey,
  NtbMeasure,
  NtbPortfolio,
  NtbRoleKey,
  NtbScopeContext,
  NtbStream,
  NtbUnit,
} from '../../domain/entities/ntb.entities';
import { NtbCalculatorDomainService } from '../../domain/services/ntb-calculator.domain-service';
import { NTB_REPOSITORY_PORT, type NtbRepositoryPort } from '../ports/ntb.repository.port';
import { resolveNtbAccess } from './ntb-access.helper';

export interface FilterNtbReportInput {
  readonly measure: NtbMeasure;
  readonly rbhType?: NtbPortfolio;
  readonly stream?: NtbStream;
  readonly roleKey?: NtbRoleKey;
  readonly asOfDate?: string;
  readonly ids: NtbHierarchyIds;
}

const ALLOWED_ID_KEYS: Readonly<Record<NtbPortfolio, ReadonlySet<NtbIdKey>>> = {
  ALL: new Set<NtbIdKey>(['rbh_id', 'area_id', 'cluster_id', 'branch_id']),
  RETAIL: new Set<NtbIdKey>(['rbh_id', 'area_id', 'cluster_id', 'branch_id']),
  SME: new Set<NtbIdKey>(['rbh_id', 'cluster_id', 'branch_id']),
  DIRECT_SALES: new Set<NtbIdKey>(['rsm_id', 'ro_id']),
};

@Injectable()
export class FilterNtbReportUseCase {
  constructor(
    @Inject(NTB_REPOSITORY_PORT)
    private readonly repo: NtbRepositoryPort,
    private readonly calculator: NtbCalculatorDomainService,
  ) {}

  execute(input: FilterNtbReportInput, scope: NtbScopeContext): NtbFilterResult {
    const asOfDate = this.repo.resolveSnapshotDate(input.asOfDate);
    if (!asOfDate) {
      throw new EntityNotFoundDomainException(
        input.asOfDate
          ? `No NTB snapshot found for as_of_date "${input.asOfDate}".`
          : 'No published NTB snapshot is available.',
      );
    }

    const access = resolveNtbAccess({
      asOfDate,
      scope,
      requestedPortfolio: input.rbhType,
      repo: this.repo,
    });

    const portfolio = access.portfolio;
    const effectiveStream: NtbStream =
      portfolio === 'DIRECT_SALES' ? 'BOTH' : (input.stream ?? 'BOTH');
    const roleKey: NtbRoleKey = input.roleKey ?? 'Branch';

    const providedEntries = this.collectProvidedIds(input.ids);
    this.assertIdsCompatibleWithPortfolio(portfolio, providedEntries);

    // Load user's full scoped units BEFORE applying stream filter so hierarchy
    // validation separates invalid chains (403/404/422) from valid empty-stream views (200).
    const allScopedUnits: readonly NtbUnit[] =
      portfolio === 'DIRECT_SALES'
        ? this.repo.findOfficers(asOfDate)
        : this.repo.findServiceCentersWithMetrics({
            asOfDate,
            segment: access.segment,
            scope: access.sqlScope,
          });

    let levels = this.calculator.resolveLevels(scope.roleCode, portfolio);
    let path: readonly string[] = [];

    if (providedEntries.length > 0) {
      this.validateHierarchyIds({
        asOfDate,
        portfolio,
        scope,
        providedEntries,
        ids: input.ids,
        allScopedUnits,
      });

      const matchedPreStream = allScopedUnits.filter((unit) =>
        this.calculator.unitMatchesIds(unit, portfolio, input.ids),
      );
      if (matchedPreStream.length === 0) {
        throw new HierarchyChainMismatchException(
          'Provided hierarchy IDs do not form a valid parent-child chain.',
        );
      }

      const resolved = this.calculator.resolvePathFromMatches({
        roleCode: scope.roleCode,
        portfolio,
        ids: input.ids,
        matchedUnits: matchedPreStream,
      });
      levels = resolved.levels;
      path = resolved.path;
    }

    const sheetStream = this.calculator.streamToSheet(effectiveStream);
    const baseUnits: readonly NtbUnit[] =
      portfolio === 'DIRECT_SALES' || !sheetStream
        ? allScopedUnits
        : allScopedUnits.filter(
            (unit) => unit.kind === 'service_center' && unit.stream === sheetStream,
          );

    const portfolioBook = this.calculator.portfolioToBook(portfolio);
    const roleSummaries = portfolioBook
      ? this.repo.findRoleSummaries(asOfDate, portfolioBook)
      : [];

    return this.calculator.computeFilter({
      asOfDate,
      scope,
      portfolio,
      stream: effectiveStream,
      measure: input.measure,
      roleKey,
      baseUnits,
      levels,
      path,
      roleSummaries,
    });
  }

  private collectProvidedIds(ids: NtbHierarchyIds): Array<readonly [NtbIdKey, string]> {
    const entries: Array<readonly [NtbIdKey, string]> = [];
    const orderedKeys: readonly NtbIdKey[] = [
      'rbh_id',
      'area_id',
      'cluster_id',
      'branch_id',
      'rsm_id',
      'ro_id',
    ];
    for (const key of orderedKeys) {
      const value = ids[key]?.trim();
      if (value) {
        entries.push([key, value] as const);
      }
    }
    return entries;
  }

  private assertIdsCompatibleWithPortfolio(
    portfolio: NtbPortfolio,
    providedEntries: ReadonlyArray<readonly [NtbIdKey, string]>,
  ): void {
    const allowed = ALLOWED_ID_KEYS[portfolio];
    for (const [idKey] of providedEntries) {
      if (!allowed.has(idKey)) {
        if (portfolio === 'SME' && idKey === 'area_id') {
          throw new HierarchyChainMismatchException(
            'SME portfolio does not have an Area Head level (area_id is not permitted for SME).',
          );
        }
        throw new HierarchyChainMismatchException(
          `Hierarchy parameter "${idKey}" is not valid for portfolio "${portfolio}".`,
        );
      }
    }
  }

  private validateHierarchyIds(params: {
    readonly asOfDate: string;
    readonly portfolio: NtbPortfolio;
    readonly scope: NtbScopeContext;
    readonly providedEntries: ReadonlyArray<readonly [NtbIdKey, string]>;
    readonly ids: NtbHierarchyIds;
    readonly allScopedUnits: readonly NtbUnit[];
  }): void {
    const { asOfDate, portfolio, scope, providedEntries, allScopedUnits } = params;

    for (const [idKey, idValue] of providedEntries) {
      const singleFilter: NtbHierarchyIds = { [idKey]: idValue };
      const inScope = allScopedUnits.some((unit) =>
        this.calculator.unitMatchesIds(unit, portfolio, singleFilter),
      );
      if (inScope) {
        continue;
      }

      const existsInPortfolio = this.repo.entityExistsInSnapshot({
        asOfDate,
        portfolio,
        idKey,
        idValue,
      });
      if (existsInPortfolio) {
        throw new ScopeForbiddenException(
          `Requested ${idKey} "${idValue}" is outside your authorized scope.`,
        );
      }

      if (portfolio !== 'DIRECT_SALES' && portfolio !== 'ALL') {
        const existsInOtherBook = this.repo.entityExistsInSnapshot({
          asOfDate,
          portfolio: 'ALL',
          idKey,
          idValue,
        });
        if (existsInOtherBook) {
          if (!scope.isWholeBookLogin) {
            throw new ScopeForbiddenException(
              `Requested ${idKey} "${idValue}" is outside your authorized portfolio scope.`,
            );
          }
          throw new HierarchyChainMismatchException(
            `Requested ${idKey} "${idValue}" does not belong to the ${portfolio} portfolio.`,
          );
        }
      }

      throw new EntityNotFoundDomainException(
        `Requested ${idKey} "${idValue}" was not found for snapshot ${asOfDate}.`,
      );
    }
  }
}
