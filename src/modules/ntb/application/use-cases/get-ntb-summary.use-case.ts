import { Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundDomainException } from '../../../../shared/errors/domain.exceptions';
import type {
  NtbPortfolio,
  NtbScopeContext,
  NtbStream,
  NtbSummaryResult,
  NtbUnit,
} from '../../domain/entities/ntb.entities';
import { NtbCalculatorDomainService } from '../../domain/services/ntb-calculator.domain-service';
import { NTB_REPOSITORY_PORT, type NtbRepositoryPort } from '../ports/ntb.repository.port';
import { resolveNtbAccess } from './ntb-access.helper';

export interface GetNtbSummaryInput {
  readonly rbhType?: NtbPortfolio;
  readonly stream?: NtbStream;
  readonly asOfDate?: string;
}

@Injectable()
export class GetNtbSummaryUseCase {
  constructor(
    @Inject(NTB_REPOSITORY_PORT)
    private readonly repo: NtbRepositoryPort,
    private readonly calculator: NtbCalculatorDomainService,
  ) {}

  execute(input: GetNtbSummaryInput, scope: NtbScopeContext): NtbSummaryResult {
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

    const effectiveStream: NtbStream =
      access.portfolio === 'DIRECT_SALES' ? 'BOTH' : (input.stream ?? 'BOTH');
    const sheetStream = this.calculator.streamToSheet(effectiveStream);

    const units: readonly NtbUnit[] =
      access.portfolio === 'DIRECT_SALES'
        ? this.repo.findOfficers(asOfDate)
        : this.repo.findServiceCentersWithMetrics({
            asOfDate,
            segment: access.segment,
            stream: sheetStream || undefined,
            scope: access.sqlScope,
          });

    const portfolioBook = this.calculator.portfolioToBook(access.portfolio);
    const roleSummaries = portfolioBook
      ? this.repo.findRoleSummaries(asOfDate, portfolioBook)
      : [];

    return this.calculator.computeSummary({
      asOfDate,
      scope,
      portfolio: access.portfolio,
      stream: effectiveStream,
      units,
      roleSummaries,
    });
  }
}
