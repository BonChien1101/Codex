import { createReadStream } from 'node:fs';
import { join } from 'node:path';

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { AdminDealsService } from './admin-deals.service';

const adminAssets = join(__dirname, '../../../../apps/admin');

@Controller('admin/deals')
export class AdminDealsController {
  constructor(private readonly deals: AdminDealsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  page() {
    return new StreamableFile(createReadStream(join(adminAssets, 'deals.html')), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get('deals.js')
  @Header('Cache-Control', 'no-store')
  script() {
    return new StreamableFile(createReadStream(join(adminAssets, 'deals.js')), {
      type: 'text/javascript; charset=utf-8',
    });
  }

  @Get('deals.css')
  @Header('Cache-Control', 'no-store')
  stylesheet() {
    return new StreamableFile(createReadStream(join(adminAssets, 'deals.css')), {
      type: 'text/css; charset=utf-8',
    });
  }

  @Get('offers')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  listOffers(@Req() request: AuthenticatedRequest) {
    return this.deals.listOffers(request.account);
  }

  @Post('offers')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  createOffer(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.deals.createOffer(request.account, body);
  }

  @Put('offers/:id')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  updateOffer(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.deals.updateOffer(request.account, id, body);
  }

  @Post('offers/:id/visibility')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  setVisibility(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.deals.setVisibility(request.account, id, body);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  history(@Req() request: AuthenticatedRequest, @Query('offerId') offerId?: string) {
    return this.deals.listHistory(request.account, offerId);
  }

  @Post('mock-clock')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  mockClock(@Req() request: AuthenticatedRequest, @Body('at') at: unknown) {
    return this.deals.configureMockClock(request.account, at ?? null);
  }

  @Post('mock-reset')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  mockReset(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.deals.resetMockState(request.account, body);
  }
}

