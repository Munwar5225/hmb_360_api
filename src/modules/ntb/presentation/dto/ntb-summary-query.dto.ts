import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  Matches,
  Validate,
  type ValidatorConstraintInterface,
  ValidatorConstraint,
} from 'class-validator';
import {
  NTB_PORTFOLIOS,
  NTB_STREAMS,
  type NtbPortfolio,
  type NtbStream,
} from '../../domain/entities/ntb.entities';

@ValidatorConstraint({ name: 'isValidIsoDate', async: false })
export class IsValidIsoDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null || value === '') {
      return true;
    }
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const [yearStr, monthStr, dayStr] = value.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    const dt = new Date(Date.UTC(year, month - 1, day));
    return (
      dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
    );
  }

  defaultMessage(): string {
    return 'Invalid as_of_date format. Expected a valid calendar date YYYY-MM-DD.';
  }
}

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

export class NtbSummaryQueryDto {
  @ApiPropertyOptional({
    enum: NTB_PORTFOLIOS,
    default: 'ALL',
    description: 'Portfolio scope (GE roles only; omitted for locked roles).',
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
    description: 'Banking stream filter. Ignored when rbh_type is DIRECT_SALES.',
  })
  @IsOptional()
  @Transform(normalizeUpperOptional)
  @IsIn(NTB_STREAMS, {
    message: `Invalid stream. Expected one of: ${NTB_STREAMS.join(', ')}.`,
  })
  stream?: NtbStream;

  @ApiPropertyOptional({
    example: '2026-10-13',
    description: 'Optional snapshot date (YYYY-MM-DD). Defaults to latest published snapshot.',
  })
  @IsOptional()
  @Transform(normalizeTrimOptional)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Invalid as_of_date format. Expected YYYY-MM-DD.',
  })
  @Validate(IsValidIsoDateConstraint)
  as_of_date?: string;
}
