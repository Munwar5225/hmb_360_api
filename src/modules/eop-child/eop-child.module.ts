import { Module } from '@nestjs/common';
import { EOP_CHILD_REPOSITORY_PORT } from './application/ports/eop-child.repository.port';
import { GetBehindBaseUseCase } from './application/use-cases/get-behind-base.use-case';
import { GetFlowsUseCase } from './application/use-cases/get-flows.use-case';
import { GetMovementUseCase } from './application/use-cases/get-movement.use-case';
import { GetWeekOnWeekUseCase } from './application/use-cases/get-week-on-week.use-case';
import { BehindBaseCalculatorDomainService } from './domain/services/behind-base-calculator.domain-service';
import { FlowsCalculatorDomainService } from './domain/services/flows-calculator.domain-service';
import { MovementCalculatorDomainService } from './domain/services/movement-calculator.domain-service';
import { WeekOnWeekCalculatorDomainService } from './domain/services/week-on-week-calculator.domain-service';
import { SqliteEopChildRepository } from './infrastructure/persistence/sqlite-eop-child.repository';
import { EopChildController } from './presentation/controllers/eop-child.controller';

@Module({
  controllers: [EopChildController],
  providers: [
    {
      provide: MovementCalculatorDomainService,
      useFactory: () => new MovementCalculatorDomainService(),
    },
    {
      provide: FlowsCalculatorDomainService,
      useFactory: () => new FlowsCalculatorDomainService(),
    },
    {
      provide: WeekOnWeekCalculatorDomainService,
      useFactory: () => new WeekOnWeekCalculatorDomainService(),
    },
    {
      provide: BehindBaseCalculatorDomainService,
      useFactory: () => new BehindBaseCalculatorDomainService(),
    },
    {
      provide: EOP_CHILD_REPOSITORY_PORT,
      useClass: SqliteEopChildRepository,
    },
    GetMovementUseCase,
    GetFlowsUseCase,
    GetWeekOnWeekUseCase,
    GetBehindBaseUseCase,
  ],
  exports: [
    GetMovementUseCase,
    GetFlowsUseCase,
    GetWeekOnWeekUseCase,
    GetBehindBaseUseCase,
  ],
})
export class EopChildModule {}
