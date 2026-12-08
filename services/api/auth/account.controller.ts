import { Body, Controller, Get, Header, Headers, HttpCode, Patch, Post } from '@nestjs/common';

import { PointsWalletService } from '../points-wallet.service';
import { bearerToken } from './auth.controller';
import { AuthService } from './auth.service';

@Controller('account')
export class AccountController {
  constructor(
    private readonly auth: AuthService,
    private readonly pointsWallet: PointsWalletService,
  ) {}

  @Get('points-wallet')
  @Header('Cache-Control', 'no-store')
  async wallet(@Headers('authorization') authorization: string | undefined) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.pointsWallet.read(account.id);
  }

  @Patch('settings')
  @Header('Cache-Control', 'no-store')
  updateSettings(
    @Headers('authorization') authorization: string | undefined,
    @Body('displayName') displayName: unknown,
    @Body('themeMode') themeMode: unknown,
  ) {
    return this.auth.updateSettings(bearerToken(authorization), displayName, themeMode);
  }

  @Post('deletion-request')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  requestDeletion(
    @Headers('authorization') authorization: string | undefined,
    @Body('credential') credential: unknown,
  ) {
    return this.auth.requestDeletion(bearerToken(authorization), credential);
  }
}
