import { Body, Controller, Get, Header, HttpCode, Post, Req, UseGuards } from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { ReferralsService } from './referrals.service';

@Controller('loyalty/referrals')
@UseGuards(SessionGuard)
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@Req() request: AuthenticatedRequest) {
    return this.referrals.status(request.account.id);
  }

  @Post('code')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  createCode(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.referrals.createCode(request.account.id, body);
  }

  @Post('apply')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  applyCode(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.referrals.applyCode(request.account.id, body);
  }

  @Post('order-events')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  recordOrderEvent(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.referrals.recordOrderEvent(request.account.id, body);
  }

  @Post('mock-rule')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockRule(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.referrals.configureMockRule(request.account, body);
  }
}

