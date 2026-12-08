import { Body, Controller, Get, Header, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { DealSharesService } from './deal-shares.service';

@Controller('loyalty/deal-shares')
@UseGuards(SessionGuard)
export class DealSharesController {
  constructor(private readonly dealShares: DealSharesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@Req() request: AuthenticatedRequest, @Query('campaign') campaign?: string) {
    return this.dealShares.status(request.account.id, campaign);
  }

  @Post('links')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  createLink(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.dealShares.createLink(request.account.id, body);
  }

  @Post('open')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  openLink(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.dealShares.openLink(request.account.id, body);
  }

  @Post('order-events')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  recordOrderEvent(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.dealShares.recordOrderEvent(request.account.id, body);
  }

  @Post('mock-campaign')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockCampaign(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.dealShares.configureMockCampaign(request.account, body);
  }
}

