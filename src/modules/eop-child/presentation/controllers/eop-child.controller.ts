import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentScope } from '../../../../core/auth/decorators/current-scope.decorator';
import { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import { GetBehindBaseUseCase } from '../../application/use-cases/get-behind-base.use-case';
import { GetFlowsUseCase } from '../../application/use-cases/get-flows.use-case';
import { GetMovementUseCase } from '../../application/use-cases/get-movement.use-case';
import { GetWeekOnWeekUseCase } from '../../application/use-cases/get-week-on-week.use-case';
import {
  type BehindBaseResponse,
  type FlowsResponse,
  type MovementResponse,
  type WowResponse,
} from '../../domain/entities/eop-child.entities';
import { EopChildRequestDto } from '../dto/eop-child-request.dto';

@ApiTags('EOP Child Reports')
@ApiBearerAuth('bearer')
@Controller('eop_report/child')
export class EopChildController {
  constructor(
    private readonly getMovementUseCase: GetMovementUseCase,
    private readonly getFlowsUseCase: GetFlowsUseCase,
    private readonly getWeekOnWeekUseCase: GetWeekOnWeekUseCase,
    private readonly getBehindBaseUseCase: GetBehindBaseUseCase,
  ) {}

  @Post('movement')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Child Report 1 — RBH YTD Movement (CA Campaign Tracker)',
    description:
      'Option A drill-per-level POST endpoint for Retail Current Account Campaign Tracker (RBH → Area Head → Cluster Manager → Service Center). Returns empty_note for SME-locked roles.',
  })
  @ApiBody({ type: EopChildRequestDto, required: false })
  @ApiResponse({ status: 200, description: 'Movement level returned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid request body or date format.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid Bearer token.' })
  @ApiResponse({ status: 403, description: 'Requested entity lies outside caller scope.' })
  @ApiResponse({ status: 404, description: 'Entity ID or snapshot date not found.' })
  @ApiResponse({ status: 422, description: 'Broken or mismatched hierarchy drill chain.' })
  async getMovement(
    @CurrentScope() scope: UserRoleScope,
    @Body() body: EopChildRequestDto,
  ): Promise<MovementResponse> {
    return this.getMovementUseCase.execute({
      scope,
      asOfDate: body.as_of_date,
      rbhId: body.rbh_id,
      areaId: body.area_id,
      managerId: body.manager_id,
    });
  }

  @Post('flows')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Child Report 2 — Inflow / Outflow (Top 5 Branch & Client)',
    description:
      'Option A drill-per-level POST endpoint for Retail and SME Top-5 Inflow & Outflow across ODC, MTD, and YTD (Level 1 RBH list → Level 2 Top-5 sheet with customer breakdowns).',
  })
  @ApiBody({ type: EopChildRequestDto, required: false })
  @ApiResponse({ status: 200, description: 'Flows level returned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid segment, period, or date format.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid Bearer token.' })
  @ApiResponse({ status: 403, description: 'Requested RBH lies outside caller scope.' })
  @ApiResponse({ status: 404, description: 'RBH or snapshot date not found.' })
  @ApiResponse({
    status: 422,
    description: 'Invalid drill keys supplied for 2-level Flows report.',
  })
  async getFlows(
    @CurrentScope() scope: UserRoleScope,
    @Body() body: EopChildRequestDto,
  ): Promise<FlowsResponse> {
    return this.getFlowsUseCase.execute({
      scope,
      asOfDate: body.as_of_date,
      segment: body.segment,
      period: body.period,
      rbhId: body.rbh_id,
      areaId: body.area_id,
      managerId: body.manager_id,
    });
  }

  @Post('week-on-week')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Child Report 3 — Week on Week (Weekly SC Performance)',
    description:
      'Option A drill-per-level POST endpoint for Retail weekly Service Center performance and commitment tracking (RBH → Area Head → Cluster Manager → Service Center).',
  })
  @ApiBody({ type: EopChildRequestDto, required: false })
  @ApiResponse({ status: 200, description: 'Week on Week level returned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid request body or date format.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid Bearer token.' })
  @ApiResponse({ status: 403, description: 'Requested entity lies outside caller scope.' })
  @ApiResponse({ status: 404, description: 'Entity ID or snapshot date not found.' })
  @ApiResponse({ status: 422, description: 'Broken or mismatched hierarchy drill chain.' })
  async getWeekOnWeek(
    @CurrentScope() scope: UserRoleScope,
    @Body() body: EopChildRequestDto,
  ): Promise<WowResponse> {
    return this.getWeekOnWeekUseCase.execute({
      scope,
      asOfDate: body.as_of_date,
      rbhId: body.rbh_id,
      areaId: body.area_id,
      managerId: body.manager_id,
    });
  }

  @Post('behind-base')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Child Report 4 — Behind Base Analysis',
    description:
      'Option A drill-per-level POST endpoint tracking CM/HM, Self, and Service Centers below base across Retail (4 levels) and SME (3 levels).',
  })
  @ApiBody({ type: EopChildRequestDto, required: false })
  @ApiResponse({ status: 200, description: 'Behind Base level returned successfully.' })
  @ApiResponse({ status: 400, description: 'Invalid segment or date format.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid Bearer token.' })
  @ApiResponse({ status: 403, description: 'Requested entity lies outside caller scope.' })
  @ApiResponse({ status: 404, description: 'Entity ID or snapshot date not found.' })
  @ApiResponse({
    status: 422,
    description: 'Broken or mismatched hierarchy drill chain (or area_id on SME).',
  })
  async getBehindBase(
    @CurrentScope() scope: UserRoleScope,
    @Body() body: EopChildRequestDto,
  ): Promise<BehindBaseResponse> {
    return this.getBehindBaseUseCase.execute({
      scope,
      asOfDate: body.as_of_date,
      segment: body.segment,
      rbhId: body.rbh_id,
      areaId: body.area_id,
      managerId: body.manager_id,
    });
  }
}
