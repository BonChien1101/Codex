import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { SaleRemindersService } from './sale-reminders.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('account/sale-reminders')
@UseGuards(SessionGuard)
export class SaleRemindersController {
  constructor(private readonly reminders: SaleRemindersService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() request: AuthenticatedRequest) {
    return this.reminders.listReminders(request.account);
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  schedule(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Nội dung yêu cầu không hợp lệ.');
    }
    const payload = body as {
      requestId?: unknown;
      offerId?: unknown;
      triggerAt?: unknown;
      timeZone?: unknown;
    };
    return this.reminders.scheduleReminder(request.account, {
      requestId: payload.requestId,
      offerId: payload.offerId,
      triggerAt: payload.triggerAt,
      timeZone: payload.timeZone,
      source: 'ui',
    });
  }

  @Put(':id')
  @Header('Cache-Control', 'private, no-store')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Nội dung yêu cầu không hợp lệ.');
    }
    const payload = body as {
      offerId?: unknown;
      triggerAt?: unknown;
      timeZone?: unknown;
    };
    return this.reminders.updateReminder(request.account, id, payload);
  }

  @Delete(':id')
  @HttpCode(204)
  async cancel(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    await this.reminders.cancelReminder(request.account, id);
  }
}

