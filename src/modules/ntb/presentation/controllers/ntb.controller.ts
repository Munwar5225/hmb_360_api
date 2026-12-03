import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentScope } from '../../../../core/auth/decorators/current-scope.decorator';
import type { RoleScope } from '../../../../shared/domain/role-scope.vo';
import { FilterNtbReportUseCase } from '../../application/use-cases/filter-ntb-report.use-case';
import { GetNtbSummaryUseCase } from '../../application/use-cases/get-ntb-summary.use-case';
import type { NtbScopeContext } from '../../domain/entities/ntb.entities';
import { NtbFilterRequestDto } from '../dto/ntb-filter-request.dto';
import { NtbSummaryQueryDto } from '../dto/ntb-summary-query.dto';
import {
  type NtbFilterWireResponse,
  NtbResponsePresenter,
  type NtbSummaryWireResponse,
} from '../presenters/ntb-response.presenter';

function toNtbScopeContext(scope: RoleScope): NtbScopeContext {
  return {
    roleCode: scope.roleCode,
    person: scope.person,
    isWholeBookLogin: scope.isWholeBookLogin,
  };
}

@ApiTags('NTB Report')
@ApiBearerAuth('bearer')
@Controller('ntb_report')
export class NtbController {
  constructor(
    private readonly getNtbSummaryUseCase: GetNtbSummaryUseCase,
    private readonly filterNtbReportUseCase: FilterNtbReportUseCase,
    private readonly presenter: NtbResponsePresenter,
  ) {}

  @Get('summary')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'NTB Performance Home summary',
    description:
      'Returns the optimized 14-key metrics object, top-8 trend chart, and role breakdown for NTB Home.',
  })
  @ApiOkResponse({ description: 'NTB summary payload calculated on the backend.' })
  @ApiBadRequestResponse({ description: 'Invalid rbh_type, stream, or as_of_date parameter.' })
  @ApiUnauthorizedResponse({ description: 'Missing or malformed Bearer token.' })
  @ApiForbiddenResponse({ description: 'Requested portfolio is outside the caller role scope.' })
  @ApiNotFoundResponse({ description: 'Requested snapshot date was not found.' })
  getSummary(
    @Query() query: NtbSummaryQueryDto,
    @CurrentScope() scope: RoleScope,
  ): NtbSummaryWireResponse {
    const result = this.getNtbSummaryUseCase.execute(
      {
        rbhType: query.rbh_type,
        stream: query.stream,
        asOfDate: query.as_of_date,
      },
      toNtbScopeContext(scope),
    );
    return this.presenter.toSummaryResponse(result);
  }

  @Post('filter')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'NTB Performance drill-down & filter',
    description:
      'Returns drill context, 14-key metrics, cascading filter dropdowns, top-8 chart, Top-10 & Behind-Target accordions, sortable child list items, and role breakdown.',
  })
  @ApiOkResponse({ description: 'NTB drill-down payload calculated on the backend.' })
  @ApiBadRequestResponse({
    description: 'Invalid measure, rbh_type, stream, role_key, or as_of_date.',
  })
  @ApiUnauthorizedResponse({ description: 'Missing or malformed Bearer token.' })
  @ApiForbiddenResponse({
    description: 'Requested portfolio or hierarchy node is outside the caller role scope.',
  })
  @ApiNotFoundResponse({ description: 'Requested entity ID or snapshot date was not found.' })
  @ApiUnprocessableEntityResponse({
    description: 'Invalid or mismatched hierarchy chain for the requested portfolio.',
  })
  filterReport(
    @Body() body: NtbFilterRequestDto,
    @CurrentScope() scope: RoleScope,
  ): NtbFilterWireResponse {
    const result = this.filterNtbReportUseCase.execute(
      {
        measure: body.measure,
        rbhType: body.rbh_type,
        stream: body.stream,
        roleKey: body.role_key,
        asOfDate: body.as_of_date,
        ids: {
          rbh_id: body.rbh_id,
          area_id: body.area_id,
          cluster_id: body.cluster_id,
          branch_id: body.branch_id,
          rsm_id: body.rsm_id,
          ro_id: body.ro_id,
        },
      },
      toNtbScopeContext(scope),
    );
    return this.presenter.toFilterResponse(result);
  }
}
