import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import {
  EOP_FLOW_PERIODS,
  type EopChildSegment,
  type EopFlowPeriod,
} from '../../domain/entities/eop-child.entities';

const CHILD_SEGMENTS = ['RETAIL', 'SME'] as const;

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

export class EopChildRequestDto {
  @ApiPropertyOptional({
    description: 'Optional YYYY-MM-DD historical snapshot date from EOP Home. Omit for latest.',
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
    description:
      'Segment for 2-segment reports (flows, behind-base). Ignored on Retail-only reports.',
    enum: CHILD_SEGMENTS,
    example: 'RETAIL',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeUpper(value))
  @IsIn(CHILD_SEGMENTS, {
    message: `Invalid segment. Allowed values: ${CHILD_SEGMENTS.join(', ')}.`,
  })
  readonly segment?: EopChildSegment;

  @ApiPropertyOptional({
    description: 'Period toggle for Inflow / Outflow Level 2 (ODC, MTD, or YTD; default YTD).',
    enum: EOP_FLOW_PERIODS,
    example: 'YTD',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeUpper(value))
  @IsIn(EOP_FLOW_PERIODS, {
    message: `Invalid period. Allowed values: ${EOP_FLOW_PERIODS.join(', ')}.`,
  })
  readonly period?: EopFlowPeriod;

  @ApiPropertyOptional({
    description: 'Selected Retail RBH or SME RBH-SME item.id (Level ≥ 2).',
    example: 'Syed Shehryar Ali Zaidi',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly rbh_id?: string;

  @ApiPropertyOptional({
    description: 'Selected Retail Area Head item.id (Level ≥ 3; Retail only).',
    example: 'Soorat Khan',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly area_id?: string;

  @ApiPropertyOptional({
    description: 'Selected Cluster Manager (Retail) or Hub Manager (SME) item.id (Leaf level).',
    example: 'B001',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimToUndefined(value))
  @IsString()
  readonly manager_id?: string;
}
