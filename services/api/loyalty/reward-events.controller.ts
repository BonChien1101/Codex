import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { RewardEventsService } from './reward-events.service';

@Controller('loyalty/reward-events')
@UseGuards(SessionGuard)
export class RewardEventsController {
  constructor(private readonly rewardEvents: RewardEventsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@Req() request: AuthenticatedRequest, @Query('event') eventKey?: string) {
    return this.rewardEvents.status(request.account.id, eventKey);
  }

  @Get(':eventKey')
  @Header('Cache-Control', 'private, no-store')
  eventStatus(@Req() request: AuthenticatedRequest, @Param('eventKey') eventKey: string) {
    return this.rewardEvents.status(request.account.id, eventKey);
  }

  @Post('mock-event')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockEvent(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.rewardEvents.configureMockEvent(request.account, body);
  }

  @Post(':eventKey/play')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  play(
    @Req() request: AuthenticatedRequest,
    @Param('eventKey') eventKey: string,
    @Body() body: unknown,
  ) {
    return this.rewardEvents.play(request.account.id, eventKey, body);
  }
}

