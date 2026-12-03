import { Module } from '@nestjs/common';
import { NTB_REPOSITORY_PORT } from './application/ports/ntb.repository.port';
import { FilterNtbReportUseCase } from './application/use-cases/filter-ntb-report.use-case';
import { GetNtbSummaryUseCase } from './application/use-cases/get-ntb-summary.use-case';
import { NtbCalculatorDomainService } from './domain/services/ntb-calculator.domain-service';
import { SqliteNtbRepository } from './infrastructure/persistence/sqlite-ntb.repository';
import { NtbController } from './presentation/controllers/ntb.controller';
import { NtbResponsePresenter } from './presentation/presenters/ntb-response.presenter';

@Module({
  controllers: [NtbController],
  providers: [
    NtbCalculatorDomainService,
    SqliteNtbRepository,
    {
      provide: NTB_REPOSITORY_PORT,
      useExisting: SqliteNtbRepository,
    },
    GetNtbSummaryUseCase,
    FilterNtbReportUseCase,
    NtbResponsePresenter,
  ],
})
export class NtbModule {}
