import { Inject, Injectable } from '@nestjs/common';
import { assertValidIsoDate } from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
} from '../../../../shared/errors/domain.exceptions';
import {
  type BehindBaseResponse,
  type EopChildSegment,
} from '../../domain/entities/eop-child.entities';
import { BehindBaseCalculatorDomainService } from '../../domain/services/behind-base-calculator.domain-service';
import { isSmeOnlyScope, normalizeId } from '../../domain/services/eop-child-scope.helper';
import {
  EOP_CHILD_REPOSITORY_PORT,
  type EopChildRepositoryPort,
} from '../ports/eop-child.repository.port';

export interface GetBehindBaseInput {
  readonly scope: UserRoleScope;
  readonly asOfDate?: string;
  readonly segment?: EopChildSegment;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

@Injectable()
export class GetBehindBaseUseCase {
  constructor(
    @Inject(EOP_CHILD_REPOSITORY_PORT)
    private readonly repo: EopChildRepositoryPort,
    private readonly calculator: BehindBaseCalculatorDomainService,
  ) {}

  async execute(input: GetBehindBaseInput): Promise<BehindBaseResponse> {
    const validDate = input.asOfDate ? assertValidIsoDate(input.asOfDate) : undefined;
    const segment: EopChildSegment =
      input.segment ?? (isSmeOnlyScope(input.scope) ? 'SME' : 'RETAIL');

    if (segment === 'SME' && normalizeId(input.areaId)) {
      throw new HierarchyChainMismatchException(
        'area_id is not valid for the SME segment (SME drills RBH-SME → Hub Manager → Service Center).',
      );
    }

    const snapshot = await this.repo.resolveSnapshot('behind_base', validDate);
    if (!snapshot) {
      throw new EntityNotFoundDomainException(
        validDate
          ? `No Behind Base snapshot available on or before ${validDate}.`
          : 'No Behind Base snapshot is available.',
      );
    }

    const dataset = await this.repo.getBehindBaseDataset(snapshot, segment);
    return this.calculator.calculate({
      dataset,
      scope: input.scope,
      rbhId: input.rbhId,
      areaId: input.areaId,
      managerId: input.managerId,
    });
  }
}
