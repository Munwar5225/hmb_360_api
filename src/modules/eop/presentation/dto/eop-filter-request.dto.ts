import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';
import {
  BANKING_STREAMS,
  type BankingStream,
  EOP_ACCOUNT_TYPES,
  EOP_PORTFOLIOS,
  type EopAccountType,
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

export class EopFilterRequestDto {
  @ApiProperty({
    description: 'Deposit book to drill into.',
    enum: EOP_ACCOUNT_TYPES,
    example: 'CA',
  })
  @Transform(({ value }: { value: unknown }) => normalizeUpper(value))
  @IsNotEmpty({ message: 'accounts_type is required.' })
  @IsIn(EOP_ACCOUNT_TYPES, {
    message: `Invalid accounts_type. Allowed values: ${EOP_ACCOUNT_TYPES.join(', ')}.`,
  })
  readonly accounts_type!: EopAccountType;

  @ApiPropertyOptional({
    description: 'Historical snapshot date in YYYY-MM-DD format. Omit or pass null for latest.',
    example: '2026-09-22',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Invalid as_of_date format. Expected YYYY-MM-DD.',
  })
  readonly as_of_date?: string;

  @ApiPropertyOptional({
    description: 'Portfolio filter (GE_RETAIL only). Pass null or omit for locked roles.',
    enum: EOP_PORTFOLIOS,
    example: 'RETAIL',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeUpper(value))
  @IsIn(EOP_PORTFOLIOS, {
    message: `Invalid rbh_type. Allowed values: ${EOP_PORTFOLIOS.join(', ')}.`,
  })
  readonly rbh_type?: EopPortfolio;

  @ApiPropertyOptional({
    description: 'Banking stream filter (BOTH default). Ignored for DIRECT_SALES.',
    enum: BANKING_STREAMS,
    example: 'BOTH',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeStreamDtoValue(value))
  @IsIn(BANKING_STREAMS, {
    message: `Invalid stream. Allowed values: ${BANKING_STREAMS.join(', ')}.`,
  })
  readonly stream?: BankingStream;

  @ApiPropertyOptional({
    description: 'Selected RBH (Retail) or RBH-SME (SME) ID.',
    example: '343',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly rbh_id?: string;

  @ApiPropertyOptional({
    description: 'Selected Area Head ID (Retail only; forbidden for SME).',
    example: null,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly area_id?: string;

  @ApiPropertyOptional({
    description: 'Selected Cluster Manager ID (Retail) or Hub Manager ID (SME).',
    example: null,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly cluster_id?: string;

  @ApiPropertyOptional({
    description: 'Selected Service Center ID (or RSM ID for DIRECT_SALES).',
    example: null,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly branch_id?: string;
}
