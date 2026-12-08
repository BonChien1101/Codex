import {
  Body, Controller, DefaultValuePipe, Get, Header, Headers, HttpCode, Param, ParseBoolPipe, ParseEnumPipe, ParseUUIDPipe, Post,
} from '@nestjs/common';

import { bearerToken } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { MockDeliveryStatus, MockSupplierOutcome } from './mock-supplier';
import { RewardsService } from './rewards.service';

@Controller('rewards')
export class RewardsController {
  constructor(
    private readonly auth: AuthService,
    private readonly rewards: RewardsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async catalog(@Headers('authorization') authorization: string | undefined) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.rewards.catalog(account.id);
  }

  @Get('my-gifts')
  @Header('Cache-Control', 'no-store')
  async gifts(@Headers('authorization') authorization: string | undefined) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.rewards.gifts(account.id);
  }

  @Get('my-gifts/:id')
  @Header('Cache-Control', 'no-store')
  async giftDetails(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.rewards.giftDetails(account.id, id);
  }

  @Post(':id/redeem')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async redeem(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string,
    @Body('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
    @Body('defer', new DefaultValuePipe(false), ParseBoolPipe) defer: boolean,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.rewards.redeem(account.id, id, requestId, defer);
  }

  @Post('my-gifts/:id/mock-callback')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async mockCallback(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body('outcome', new ParseEnumPipe(MockSupplierOutcome)) outcome: MockSupplierOutcome,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.rewards.mockCallback(account.id, id, outcome);
  }

  @Post('my-gifts/:id/mock-delivery')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async mockDelivery(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body('status', new ParseEnumPipe(MockDeliveryStatus)) status: MockDeliveryStatus,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.rewards.mockDelivery(account.id, id, status);
  }
}
