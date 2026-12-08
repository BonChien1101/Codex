import { Body, Controller, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';

import { bearerToken } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { AffiliateReconciliationService } from './affiliate-reconciliation.service';
import { marketplaceNames } from './affiliate-provider';
import { AffiliateService } from './affiliate.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('affiliate')
export class AffiliateController {
  constructor(
    private readonly affiliate: AffiliateService,
    private readonly auth: AuthService,
    private readonly reconciliation: AffiliateReconciliationService,
  ) {}

  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  preview(@Body('url') url: unknown, @Body('offerId') offerId: unknown) {
    return this.affiliate.preview(url, offerId);
  }

  @Post('clicks')
  @Header('Cache-Control', 'no-store')
  async confirm(
    @Headers('authorization') authorization: string | undefined,
    @Body('requestId', uuid) requestId: string,
    @Body('url') url: unknown,
    @Body('offerId') offerId: unknown,
    @Body('expectedProductUrl') expectedProductUrl: unknown,
    @Body('shareOpenId') shareOpenId?: unknown,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.affiliate.confirm(account.id, requestId, url, offerId, expectedProductUrl, shareOpenId);
  }

  @Post('clicks/:id/mock-orders')
  @Header('Cache-Control', 'no-store')
  async simulateOrder(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', uuid) id: string,
    @Body('scenario') scenario: unknown,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.affiliate.simulateOrder(account.id, id, scenario);
  }

  @Post('orders/:id/mock-settlement')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async simulateSettlement(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', uuid) id: string,
    @Body('scenario') scenario: unknown,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.reconciliation.simulateSettlement(account.id, id, scenario);
  }

  @Post('orders/:id/mock-events')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async simulateEvent(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', uuid) id: string,
    @Body('eventId') eventId: unknown,
    @Body('version') version: unknown,
    @Body('status') status: unknown,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.reconciliation.simulateEvent(account.id, id, eventId, version, status);
  }

  @Post('orders/:id/mock-spend')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async simulateSpend(
    @Headers('authorization') authorization: string | undefined,
    @Param('id', uuid) id: string,
    @Body('requestId', uuid) requestId: string,
    @Body('points') points: unknown,
  ) {
    const { account } = await this.auth.restore(bearerToken(authorization));
    return this.reconciliation.simulateSpend(account.id, id, requestId, points);
  }

  @Get('mock/:id')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  mock(@Param('id', uuid) id: string) {
    return this.renderDestination(id, false);
  }

  @Get('mock-marketplace')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  mockMarketplace() {
    return this.renderMockPage('Sàn mẫu', marketplaceNames.shopee);
  }

  @Get('web/:id')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  web(@Param('id', uuid) id: string) {
    return this.renderDestination(id, true);
  }

  private async renderDestination(id: string, fallback: boolean) {
    const click = await this.affiliate.destination(id);
    const title = fallback ? 'Trang web dự phòng' : 'Trang đích mô phỏng';
    const fallbackLink = fallback ? '' : `<p><a href="${click.webPath}">Mở web dự phòng</a></p>`;
    return this.renderMockPage(title, click.marketplaceName, `
  <p>Mã lượt nhấp <code>${click.id}</code></p>
  ${fallbackLink}`);
  }

  private renderMockPage(title: string, marketplace: string, details = '') {
    return `<!doctype html>
<html lang="vi">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Noti</title>
<style>
  body { margin: 3rem auto; padding: 0 1.25rem; max-width: 36rem; font: 1rem/1.5 system-ui; }
  code { overflow-wrap: anywhere; }
</style>
<main>
  <h1>${title}</h1>
  <p>Sàn: ${marketplace}</p>${details}
</main>
</html>`;
  }
}
