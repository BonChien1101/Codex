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
import { AdminRewardsService } from './admin-rewards.service';

const adminAssets = join(__dirname, '../../../../apps/admin');

@Controller('admin/rewards')
export class AdminRewardsController {
  constructor(private readonly rewards: AdminRewardsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  page() {
    return new StreamableFile(createReadStream(join(adminAssets, 'rewards.html')), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get('rewards.js')
  @Header('Cache-Control', 'no-store')
  script() {
    return new StreamableFile(createReadStream(join(adminAssets, 'rewards.js')), {
      type: 'text/javascript; charset=utf-8',
    });
  }

  @Get('rewards.css')
  @Header('Cache-Control', 'no-store')
  stylesheet() {
    return new StreamableFile(createReadStream(join(adminAssets, 'rewards.css')), {
      type: 'text/css; charset=utf-8',
    });
  }

  @Get('items')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  listItems(
    @Req() request: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('kind') kind?: string,
    @Query('status') status?: string,
  ) {
    return this.rewards.listItems(request.account, { q, kind, status });
  }

  @Post('items')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  createItem(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.rewards.createItem(request.account, body);
  }

  @Put('items/:id')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  updateItem(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.rewards.updateItem(request.account, id, body);
  }

  @Post('items/:id/visibility')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  setVisibility(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.rewards.setVisibility(request.account, id, body);
  }

  @Get('redemptions')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  redemptions(
    @Req() request: AuthenticatedRequest,
    @Query('rewardId') rewardId?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.rewards.listRedemptions(request.account, { rewardId, status, q });
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  history(
    @Req() request: AuthenticatedRequest,
    @Query('rewardId') rewardId?: string,
    @Query('q') q?: string,
  ) {
    return this.rewards.listHistory(request.account, { rewardId, q });
  }

  @Post('mock-reset')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  mockReset(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.rewards.resetMockState(request.account, body);
  }
}

