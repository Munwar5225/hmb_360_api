import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentScope } from '../../../../core/auth/decorators/current-scope.decorator';
import { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import { FilterEopReportUseCase } from '../../application/use-cases/filter-eop-report.use-case';
import { GetEopSummaryUseCase } from '../../application/use-cases/get-eop-summary.use-case';
import { EopFilterRequestDto } from '../dto/eop-filter-request.dto';
import { EopSummaryQueryDto } from '../dto/eop-summary-query.dto';
import {
  type EopFilterWireResponse,
  EopResponsePresenter,
  type EopSummaryWireResponse,
} from '../presenters/eop-response.presenter';

@ApiTags('EOP Report')
@ApiBearerAuth('bearer')
@Controller('eop_report')
export class EopController {
  constructor(
    private readonly getEopSummaryUseCase: GetEopSummaryUseCase,
    private readonly filterEopReportUseCase: FilterEopReportUseCase,
    private readonly presenter: EopResponsePresenter,
  ) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Get EOP Home summary',
    description:
      'Returns server-calculated Total Deposits hero card, portfolio-scoped child reports, 3-basis trend chart, and all 5 deposit book cards (CA, SA, HCS, TD, CASA).',
  })
  @ApiResponse({ status: 200, description: 'EOP summary returned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid query parameter or date format.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid Bearer token.' })
  @ApiResponse({ status: 403, description: 'Requested portfolio is outside caller role scope.' })
  @ApiResponse({
    status: 404,
    description: 'No EOP snapshot available on or before requested date.',
  })
  async getSummary(
    @CurrentScope() scope: UserRoleScope,
    @Query() query: EopSummaryQueryDto,
  ): Promise<EopSummaryWireResponse> {
    const result = await this.getEopSummaryUseCase.execute({
      scope,
      asOfDate: query.as_of_date,
      rbhType: query.rbh_type,
      stream: query.stream,
    });
    return this.presenter.presentSummary(result);
  }

  @Post('filter')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Drill down one level into the EOP hierarchy',
    description:
      'Returns the opened node totals strip, 3-basis drill chart, 5 accordions, cascading filter dropdowns, and direct children list for the selected deposit book.',
  })
  @ApiResponse({ status: 200, description: 'EOP drill-down level returned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid request body, accounts_type, or date format.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid Bearer token.' })
  @ApiResponse({
    status: 403,
    description: 'Requested portfolio or entity lies outside caller scope.',
  })
  @ApiResponse({ status: 404, description: 'Entity ID or snapshot date not found.' })
  @ApiResponse({ status: 422, description: 'Invalid hierarchy chain or Retail/SME mixing.' })
  async filter(
    @CurrentScope() scope: UserRoleScope,
    @Body() body: EopFilterRequestDto,
  ): Promise<EopFilterWireResponse> {
    const result = await this.filterEopReportUseCase.execute({
      scope,
      accountsType: body.accounts_type,
      asOfDate: body.as_of_date,
      rbhType: body.rbh_type,
      stream: body.stream,
      rbhId: body.rbh_id,
      areaId: body.area_id,
      clusterId: body.cluster_id,
      branchId: body.branch_id,
    });
    return this.presenter.presentFilter(result);
  }
}
