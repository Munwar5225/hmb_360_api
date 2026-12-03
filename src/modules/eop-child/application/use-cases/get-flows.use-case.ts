import { Inject, Injectable } from '@nestjs/common';
import { assertValidIsoDate } from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../../shared/errors/domain.exceptions';
import {
  type EopChildSegment,
  type EopFlowPeriod,
  type FlowsResponse,
} from '../../domain/entities/eop-child.entities';
import {
  isSmeOnlyScope,
  normalizeId,
  segmentHeadLabel,
} from '../../domain/services/eop-child-scope.helper';
import { FlowsCalculatorDomainService } from '../../domain/services/flows-calculator.domain-service';
import {
  EOP_CHILD_REPOSITORY_PORT,
  type EopChildRepositoryPort,
} from '../ports/eop-child.repository.port';

export interface GetFlowsInput {
  readonly scope: UserRoleScope;
  readonly asOfDate?: string;
  readonly segment?: EopChildSegment;
  readonly period?: EopFlowPeriod;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

@Injectable()
export class GetFlowsUseCase {
  constructor(
    @Inject(EOP_CHILD_REPOSITORY_PORT)
    private readonly repo: EopChildRepositoryPort,
    private readonly calculator: FlowsCalculatorDomainService,
  ) {}

  async execute(input: GetFlowsInput): Promise<FlowsResponse> {
    const validDate = input.asOfDate ? assertValidIsoDate(input.asOfDate) : undefined;
    const reqRbhId = normalizeId(input.rbhId);
    const reqAreaId = normalizeId(input.areaId);
    const reqManagerId = normalizeId(input.managerId);

    if (reqAreaId || reqManagerId) {
      throw new HierarchyChainMismatchException(
        'area_id and manager_id are not valid for Inflow / Outflow (2-level report: RBH → Top-5 Sheet).',
      );
    }

    const segment: EopChildSegment =
      input.segment ?? (isSmeOnlyScope(input.scope) ? 'SME' : 'RETAIL');
    const period: EopFlowPeriod = input.period ?? 'YTD';

    const snapshot = await this.repo.resolveSnapshot('flows', validDate);
    if (!snapshot) {
      throw new EntityNotFoundDomainException(
        validDate
          ? `No Inflow / Outflow snapshot available on or before ${validDate}.`
          : 'No Inflow / Outflow snapshot is available.',
      );
    }

    const { meta, allHeads, scopedHeads } = await this.repo.getFlowsHeadCatalog(
      snapshot,
      segment,
      input.scope,
    );

    let rbhId = reqRbhId;
    if (rbhId) {
      if (!allHeads.includes(rbhId)) {
        throw new EntityNotFoundDomainException(
          `${segmentHeadLabel(segment)} "${rbhId}" was not found in Inflow / Outflow (${segment}).`,
        );
      }
      if (!scopedHeads.includes(rbhId)) {
        throw new ScopeForbiddenDomainException(
          `${segmentHeadLabel(segment)} "${rbhId}" is outside your authorized scope.`,
        );
      }
    } else if (scopedHeads.length === 0) {
      return this.calculator.buildEmptyResponse({
        meta,
        segment,
        scope: input.scope,
      });
    } else if (input.scope.eopStartDepth(segment) >= 1 && scopedHeads.length === 1) {
      rbhId = scopedHeads[0] ?? '';
    }

    if (!rbhId) {
      const summaries = await this.repo.getFlowsLevel1Summaries(
        snapshot.asOfDate,
        segment,
        scopedHeads,
      );
      return this.calculator.buildLevel1Response({
        meta,
        segment,
        scope: input.scope,
        heads: summaries,
      });
    }

    const sheet = await this.repo.getFlowsHeadPeriodSheet(
      snapshot.asOfDate,
      segment,
      rbhId,
      period,
    );
    return this.calculator.buildLevel2Response({
      meta,
      segment,
      scope: input.scope,
      sheet,
    });
  }
}
