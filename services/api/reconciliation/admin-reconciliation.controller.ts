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
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { AdminReconciliationService } from './admin-reconciliation.service';

const adminAssets = join(__dirname, '../../../../apps/admin');
const uuid = new ParseUUIDPipe();

@Controller('admin/reconciliation')
export class AdminReconciliationController {
  constructor(private readonly service: AdminReconciliationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  page() {
    return new StreamableFile(createReadStream(join(adminAssets, 'reconciliation.html')), {
      type: 'text/html; charset=utf-8',
    });
  }

  @Get('reconciliation.js')
  @Header('Cache-Control', 'no-store')
  script() {
    return new StreamableFile(createReadStream(join(adminAssets, 'reconciliation.js')), {
      type: 'text/javascript; charset=utf-8',
    });
  }

  @Get('reconciliation.css')
  @Header('Cache-Control', 'no-store')
  stylesheet() {
    return new StreamableFile(createReadStream(join(adminAssets, 'reconciliation.css')), {
      type: 'text/css; charset=utf-8',
    });
  }

  @Get('orders')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  listOrders(
    @Req() request: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('marketplaceId') marketplaceId?: string,
    @Query('status') status?: string,
  ) {
    return this.service.listOrders(request.account, { q, marketplaceId, status });
  }

  @Get('orders/:id')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  readOrder(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.service.readOrder(request.account, id);
  }

  @Post('orders/:id/events')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  reconcileOrderEvent(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return this.service.reconcileOrderEvent(request.account, id, body);
  }

  @Get('complaints')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  listComplaints(
    @Req() request: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('marketplaceId') marketplaceId?: string,
    @Query('status') status?: string,
    @Query('kind') kind?: string,
  ) {
    return this.service.listComplaints(request.account, { q, marketplaceId, status, kind });
  }

  @Get('complaints/:id')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  readComplaint(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.service.readComplaint(request.account, id);
  }

  @Get('complaints/:id/evidence/:evidenceId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @UseGuards(SessionGuard)
  async readComplaintEvidence(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Param('evidenceId', uuid) evidenceId: string,
  ) {
    const { fileName, contentType, content } = await this.service.readComplaintEvidence(
      request.account,
      id,
      evidenceId,
    );
    const encodedName = encodeURIComponent(fileName).replace(/[!'()*]/g, (letter) =>
      '%' + letter.charCodeAt(0).toString(16).toUpperCase(),
    );
    return new StreamableFile(content, {
      type: contentType,
      disposition: `attachment; filename*=UTF-8''${encodedName}`,
    });
  }

  @Post('complaints/:id/respond')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  respondComplaint(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return this.service.respondComplaint(request.account, id, body);
  }

  @Post('complaints/:id/decide')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  decideComplaint(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    return this.service.decideComplaint(request.account, id, body);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  history(
    @Req() request: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('targetKind') targetKind?: string,
    @Query('orderLineId') orderLineId?: string,
    @Query('complaintId') complaintId?: string,
  ) {
    return this.service.listHistory(request.account, {
      q,
      targetKind,
      orderLineId,
      complaintId,
    });
  }

  @Post('mock-reset')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  mockReset(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.resetMockState(request.account, body);
  }
}

