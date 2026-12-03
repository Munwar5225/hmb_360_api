import { Inject, Injectable } from '@nestjs/common';
import { assertValidIsoDate } from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import { EntityNotFoundDomainException } from '../../../../shared/errors/domain.exceptions';
import { type MovementResponse } from '../../domain/entities/eop-child.entities';
import { MovementCalculatorDomainService } from '../../domain/services/movement-calculator.domain-service';
import {
  EOP_CHILD_REPOSITORY_PORT,
  type EopChildRepositoryPort,
} from '../ports/eop-child.repository.port';

export interface GetMovementInput {
  readonly scope: UserRoleScope;
  readonly asOfDate?: string;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

@Injectable()
export class GetMovementUseCase {
  constructor(
    @Inject(EOP_CHILD_REPOSITORY_PORT)
    private readonly repo: EopChildRepositoryPort,
    private readonly calculator: MovementCalculatorDomainService,
  ) {}

  async execute(input: GetMovementInput): Promise<MovementResponse> {
    const validDate = input.asOfDate ? assertValidIsoDate(input.asOfDate) : undefined;
    const snapshot = await this.repo.resolveSnapshot('movement', validDate);
    if (!snapshot) {
      throw new EntityNotFoundDomainException(
        validDate
          ? `No Movement snapshot available on or before ${validDate}.`
          : 'No Movement snapshot is available.',
      );
    }

    const dataset = await this.repo.getMovementDataset(snapshot);
    return this.calculator.calculate({
      dataset,
      scope: input.scope,
      rbhId: input.rbhId,
      areaId: input.areaId,
      managerId: input.managerId,
    });
  }
}
