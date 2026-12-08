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
import { AdminOperationsService } from './admin-operations.service';

const adminAssets = join(__dirname, '../../../../apps/admin');

@Controller('admin/operations')
export class AdminOperationsController {
  constructor(private readonly operations: AdminOperationsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  page() {
    return new StreamableFile(createReadStream(join(adminAssets, 'operations.html')), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get('operations.js')
  @Header('Cache-Control', 'no-store')
  script() {
    return new StreamableFile(createReadStream(join(adminAssets, 'operations.js')), {
      type: 'text/javascript; charset=utf-8',
    });
  }

  @Get('operations.css')
  @Header('Cache-Control', 'no-store')
  stylesheet() {
    return new StreamableFile(createReadStream(join(adminAssets, 'operations.css')), {
      type: 'text/css; charset=utf-8',
    });
  }

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  overview(@Req() request: AuthenticatedRequest) {
    return this.operations.getOverview(request.account);
  }

  @Post('rules/:programKey/publish')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  publishRule(
    @Req() request: AuthenticatedRequest,
    @Param('programKey') programKey: string,
    @Body() body: unknown,
  ) {
    return this.operations.publishProgramRule(request.account, programKey, body);
  }

  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  notifications(@Req() request: AuthenticatedRequest) {
    return this.operations.getNotifications(request.account);
  }

  @Put('notifications/config')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  updateNotificationConfig(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.operations.updateNotificationConfig(request.account, body);
  }

  @Post('notifications/verify')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  verifyNotificationDispatch(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.operations.verifyNotificationDispatch(request.account, body);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  history(
    @Req() request: AuthenticatedRequest,
    @Query('scope') scope?: string,
    @Query('targetKey') targetKey?: string,
    @Query('q') q?: string,
  ) {
    return this.operations.listHistory(request.account, { scope, targetKey, q });
  }

  @Post('mock-clock')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  mockClock(@Req() request: AuthenticatedRequest, @Body('at') at: unknown) {
    return this.operations.configureMockClock(request.account, at ?? null);
  }

  @Post('mock-reset')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  mockReset(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.operations.resetMockState(request.account, body);
  }
}

