import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../../identity/public/auth.decorators.js';
import {
  AdminDashboardStatsResponseDto,
  LandlordRevenueReportQueryDto,
  LandlordRevenueReportResponseDto,
  PropertiesByCityReportQueryDto,
  PropertiesByCityReportResponseDto,
  StaffPerformanceReportQueryDto,
  StaffPerformanceReportResponseDto,
} from './dto/dashboard.dto.js';
import { DashboardService } from './dashboard.service.js';

@ApiTags('Admin')
@ApiBearerAuth('JWT-auth')
@Roles('admin')
@Controller('admin')
export class DashboardController {
  constructor(
    @Inject(DashboardService)
    private readonly service: DashboardService,
  ) {}

  @Get('dashboard/stats')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Get aggregated platform-wide KPIs and previews for admin dashboard',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: AdminDashboardStatsResponseDto,
  })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, description: 'Unauthorized' })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Admin role required',
  })
  async getDashboardStats(): Promise<AdminDashboardStatsResponseDto> {
    return this.service.getDashboardStats();
  }

  @Get('reports/properties-by-city')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Detailed statistical report: apartments, listings, contracts, rent & ratings grouped by city and neighborhood',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: PropertiesByCityReportResponseDto,
  })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: 'Invalid query' })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, description: 'Unauthorized' })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Admin role required',
  })
  async getPropertiesByCityReport(
    @Query() query: PropertiesByCityReportQueryDto,
  ): Promise<PropertiesByCityReportResponseDto> {
    return this.service.getPropertiesByCityReport(query);
  }

  @Get('reports/staff-performance')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Detailed statistical report: staff assignment workload and completion rates grouped by staff member',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: StaffPerformanceReportResponseDto,
  })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: 'Invalid query' })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, description: 'Unauthorized' })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Admin role required',
  })
  async getStaffPerformanceReport(
    @Query() query: StaffPerformanceReportQueryDto,
  ): Promise<StaffPerformanceReportResponseDto> {
    return this.service.getStaffPerformanceReport(query);
  }

  @Get('reports/landlord-revenue')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Detailed statistical report: landlord inventory, active contracts, monthly rent, and ratings',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: LandlordRevenueReportResponseDto,
  })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: 'Invalid query' })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, description: 'Unauthorized' })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Admin role required',
  })
  async getLandlordRevenueReport(
    @Query() query: LandlordRevenueReportQueryDto,
  ): Promise<LandlordRevenueReportResponseDto> {
    return this.service.getLandlordRevenueReport(query);
  }
}
