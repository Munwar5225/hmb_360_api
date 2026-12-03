import { Module } from '@nestjs/common';
import { EOP_REPOSITORY_PORT } from './application/ports/eop.repository.port';
import { FilterEopReportUseCase } from './application/use-cases/filter-eop-report.use-case';
import { GetEopSummaryUseCase } from './application/use-cases/get-eop-summary.use-case';
import { EopCalculatorDomainService } from './domain/services/eop-calculator.domain-service';
import { EopHierarchyResolverDomainService } from './domain/services/eop-hierarchy-resolver.domain-service';
import { SqliteEopRepository } from './infrastructure/persistence/sqlite-eop.repository';
import { EopController } from './presentation/controllers/eop.controller';
import { EopResponsePresenter } from './presentation/presenters/eop-response.presenter';

@Module({
  controllers: [EopController],
  providers: [
    EopCalculatorDomainService,
    EopHierarchyResolverDomainService,
    GetEopSummaryUseCase,
    FilterEopReportUseCase,
    EopResponsePresenter,
    {
      provide: EOP_REPOSITORY_PORT,
      useClass: SqliteEopRepository,
    },
  ],
  exports: [GetEopSummaryUseCase, FilterEopReportUseCase],
})
export class EopModule {}
