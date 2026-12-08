import { Body, Controller, Get, Header, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { DailyMissionsService } from './daily-missions.service';
import { LoyaltyService } from './loyalty.service';

@Controller('loyalty')
@UseGuards(SessionGuard)
export class LoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyService,
    private readonly missions: DailyMissionsService,
  ) {}

  @Get('check-in')
  @Header('Cache-Control', 'private, no-store')
  status(@Req() request: AuthenticatedRequest) {
    return this.loyalty.status(request.account.id);
  }

  @Post('check-in')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  checkIn(@Req() request: AuthenticatedRequest) {
    return this.loyalty.checkIn(request.account.id);
  }

  @Get('missions')
  @Header('Cache-Control', 'private, no-store')
  missionStatus(@Req() request: AuthenticatedRequest) {
    return this.missions.status(request.account.id);
  }

  @Post('missions/:missionKey/join')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  joinMission(@Req() request: AuthenticatedRequest, @Param('missionKey') missionKey: string) {
    return this.missions.join(request.account.id, missionKey);
  }

  @Post('missions/deal-views')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  recordDealView(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.missions.recordDealView(request.account.id, body);
  }

  @Post('missions/order-events')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  recordOrderEvent(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.missions.recordOrderEvent(request.account.id, body);
  }

  @Post('missions/mock-rule')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockMissionRule(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.missions.configureMockRule(request.account, body);
  }

  @Post('mock-clock')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockClock(@Req() request: AuthenticatedRequest, @Body('at') at: unknown) {
    return this.loyalty.configureMockClock(request.account, at ?? null);
  }

  @Post('mock-rule')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockRule(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.loyalty.configureMockRule(request.account, body);
  }
}

