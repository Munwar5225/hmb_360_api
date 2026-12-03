import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, Validate } from 'class-validator';
import {
  NTB_MEASURES,
  NTB_PORTFOLIOS,
  NTB_ROLE_KEYS,
  NTB_STREAMS,
  type NtbMeasure,
  type NtbPortfolio,
  type NtbRoleKey,
  type NtbStream,
} from '../../domain/entities/ntb.entities';
import { IsValidIsoDateConstraint } from './ntb-summary-query.dto';

function normalizeUpperOptional({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed.toUpperCase();
  }
  return value;
}

function normalizeUpperRequired({ value }: { value: unknown }): unknown {
  if (typeof value === 'string') {
    return value.trim().toUpperCase();
  }
  return value;
}

function normalizeTrimOptional({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  }
  return value;
}

export class NtbFilterRequestDto {
  @ApiProperty({
    enum: NTB_MEASURES,
    example: 'OPENED',
    description: 'Active NTB measure (OPENED or FUNDED).',
  })
  @Transform(normalizeUpperRequired)
  @IsNotEmpty({ message: 'measure is required. Expected OPENED or FUNDED.' })
  @IsIn(NTB_MEASURES, {
    message: `Invalid measure. Expected one of: ${NTB_MEASURES.join(', ')}.`,
  })
  measure!: NtbMeasure;

  @ApiPropertyOptional({
    enum: NTB_PORTFOLIOS,
    nullable: true,
    example: 'RETAIL',
    description: 'Portfolio scope (GE roles only; null or omitted for locked roles).',
  })
  @IsOptional()
  @Transform(normalizeUpperOptional)
  @IsIn(NTB_PORTFOLIOS, {
    message: `Invalid rbh_type. Expected one of: ${NTB_PORTFOLIOS.join(', ')}.`,
  })
  rbh_type?: NtbPortfolio;

  @ApiPropertyOptional({
    enum: NTB_STREAMS,
    default: 'BOTH',
    example: 'BOTH',
    description: 'Banking stream filter. Ignored when rbh_type is DIRECT_SALES.',
  })
  @IsOptional()
  @Transform(normalizeUpperOptional)
  @IsIn(NTB_STREAMS, {
    message: `Invalid stream. Expected one of: ${NTB_STREAMS.join(', ')}.`,
  })
  stream?: NtbStream;

  @ApiPropertyOptional({
    enum: NTB_ROLE_KEYS,
    default: 'Branch',
    example: 'Branch',
    description: 'Workbook role key whose figures are displayed (default "Branch" = Total - RO).',
  })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsIn(NTB_ROLE_KEYS, {
    message: `Invalid role_key. Expected one of: ${NTB_ROLE_KEYS.join(', ')}.`,
  })
  role_key?: NtbRoleKey;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-10-13',
    description: 'Optional snapshot date (YYYY-MM-DD). Defaults to latest snapshot.',
  })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Invalid as_of_date format. Expected YYYY-MM-DD.',
  })
  @Validate(IsValidIsoDateConstraint)
  as_of_date?: string;

  @ApiPropertyOptional({ nullable: true, example: 'Syed Shehryar Ali Zaidi' })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsString({ message: 'rbh_id must be a string.' })
  rbh_id?: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsString({ message: 'area_id must be a string.' })
  area_id?: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsString({ message: 'cluster_id must be a string.' })
  cluster_id?: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsString({ message: 'branch_id must be a string.' })
  branch_id?: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsString({ message: 'rsm_id must be a string.' })
  rsm_id?: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @IsString({ message: 'ro_id must be a string.' })
  ro_id?: string;
}
