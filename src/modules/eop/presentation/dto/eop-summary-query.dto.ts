import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import {
  BANKING_STREAMS,
  type BankingStream,
  EOP_PORTFOLIOS,
  type EopPortfolio,
} from '../../../../shared/domain/hierarchy-policy';

function trimToUndefined(value: unknown): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function normalizeUpper(value: unknown): unknown {
  const cleaned = trimToUndefined(value);
  return typeof cleaned === 'string' ? cleaned.toUpperCase() : cleaned;
}

function normalizeStreamDtoValue(value: unknown): unknown {
  const cleaned = trimToUndefined(value);
  if (typeof cleaned !== 'string') {
    return cleaned;
  }
  const upper = cleaned.toUpperCase().replace(/\s+/g, ' ');
  if (upper === 'CONVENTIONAL BANKING') return 'CONVENTIONAL';
  if (upper === 'ISLAMIC BANKING') return 'ISLAMIC';
  return upper;
}

export class EopSummaryQueryDto {
  @ApiPropertyOptional({
    description: 'Snapshot date in YYYY-MM-DD format. Omit for latest published snapshot.',
    example: '2026-09-22',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Invalid as_of_date format. Expected YYYY-MM-DD.',
  })
  readonly as_of_date?: string;

  @ApiPropertyOptional({
    description: 'Portfolio filter (GE_RETAIL only). Omitted for locked roles.',
    enum: EOP_PORTFOLIOS,
    example: 'ALL',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeUpper(value))
  @IsIn(EOP_PORTFOLIOS, {
    message: `Invalid rbh_type. Allowed values: ${EOP_PORTFOLIOS.join(', ')}.`,
  })
  readonly rbh_type?: EopPortfolio;

  @ApiPropertyOptional({
    description: 'Banking stream filter. Ignored when rbh_type is DIRECT_SALES.',
    enum: BANKING_STREAMS,
    example: 'BOTH',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeStreamDtoValue(value))
  @IsIn(BANKING_STREAMS, {
    message: `Invalid stream. Allowed values: ${BANKING_STREAMS.join(', ')}.`,
  })
  readonly stream?: BankingStream;
}
