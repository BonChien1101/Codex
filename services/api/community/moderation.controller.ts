import { createReadStream } from 'node:fs';
import { join } from 'node:path';

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { CommunityService } from './community.service';

const adminAssets = join(__dirname, '../../../../apps/admin');

@Controller('admin/moderation')
export class ModerationController {
  constructor(private readonly community: CommunityService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  page() {
    return new StreamableFile(createReadStream(join(adminAssets, 'moderation.html')), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get('moderation.js')
  script() {
    return new StreamableFile(createReadStream(join(adminAssets, 'moderation.js')), {
      type: 'text/javascript; charset=utf-8',
    });
  }

  @Get('moderation.css')
  stylesheet() {
    return new StreamableFile(createReadStream(join(adminAssets, 'moderation.css')), {
      type: 'text/css; charset=utf-8',
    });
  }

  @Get('queue')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  queue(@Req() request: AuthenticatedRequest) {
    return this.community.moderationQueue(request.account);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  history(@Req() request: AuthenticatedRequest) {
    return this.community.moderationHistory(request.account);
  }

  @Post('posts/:id/decisions')
  @HttpCode(204)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  decide(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: { action?: unknown; reason?: unknown; reportIds?: unknown } | undefined,
  ) {
    return this.community.decide(request.account, id, body?.action, body?.reason, body?.reportIds);
  }
}
