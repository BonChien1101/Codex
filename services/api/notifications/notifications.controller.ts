import {
  BadRequestException, Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe,
  Post, Put, Req, UseGuards,
} from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { MockPushProvider } from './mock-push-provider';
import { NotificationsService } from './notifications.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('account/notifications')
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly push: MockPushProvider,
  ) {}

  @Get('settings')
  @Header('Cache-Control', 'private, no-store')
  settings(@Req() request: AuthenticatedRequest) {
    return this.notifications.settings(request.account.id);
  }

  @Put('settings')
  saveSettings(
    @Req() request: AuthenticatedRequest,
    @Body('enabled') enabled: unknown,
    @Body('level') level: unknown,
    @Body('categoryIds') categoryIds: unknown,
  ) {
    return this.notifications.saveSettings(request.account.id, enabled, level, categoryIds);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  inbox(@Req() request: AuthenticatedRequest) {
    return this.notifications.inbox(request.account.id);
  }

  @Put(':id/read')
  @HttpCode(204)
  markRead(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.notifications.markRead(request.account.id, id);
  }

  @Post('mock-events')
  @HttpCode(200)
  publish(
    @Req() request: AuthenticatedRequest,
    @Body('eventId', uuid) eventId: string,
    @Body('dealId') dealId: unknown,
    @Body('priority') priority: unknown,
  ) {
    if (typeof dealId !== 'string' || !dealId || dealId.includes('\0') || typeof priority !== 'boolean') {
      throw new BadRequestException('Supply a deal ID and boolean priority.');
    }
    return this.push.publish(request.account.id, eventId, dealId, priority);
  }
}
