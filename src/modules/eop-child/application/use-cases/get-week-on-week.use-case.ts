import { Inject, Injectable } from '@nestjs/common';
import { assertValidIsoDate } from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import { EntityNotFoundDomainException } from '../../../../shared/errors/domain.exceptions';
import { type WowResponse } from '../../domain/entities/eop-child.entities';
import { WeekOnWeekCalculatorDomainService } from '../../domain/services/week-on-week-calculator.domain-service';
import {
  EOP_CHILD_REPOSITORY_PORT,
  type EopChildRepositoryPort,
} from '../ports/eop-child.repository.port';

export interface GetWeekOnWeekInput {
  readonly scope: UserRoleScope;
  readonly asOfDate?: string;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

@Injectable()
export class GetWeekOnWeekUseCase {
  constructor(
    @Inject(EOP_CHILD_REPOSITORY_PORT)
    private readonly repo: EopChildRepositoryPort,
    private readonly calculator: WeekOnWeekCalculatorDomainService,
  ) {}

  async execute(input: GetWeekOnWeekInput): Promise<WowResponse> {
    const validDate = input.asOfDate ? assertValidIsoDate(input.asOfDate) : undefined;
    const snapshot = await this.repo.resolveSnapshot('week_on_week', validDate);
    if (!snapshot) {
      throw new EntityNotFoundDomainException(
        validDate
          ? `No Week on Week snapshot available on or before ${validDate}.`
          : 'No Week on Week snapshot is available.',
      );
    }

    const dataset = await this.repo.getWowDataset(snapshot);
    return this.calculator.calculate({
      dataset,
      scope: input.scope,
      rbhId: input.rbhId,
      areaId: input.areaId,
      managerId: input.managerId,
    });
  }
}
