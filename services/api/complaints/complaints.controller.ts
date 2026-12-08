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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { complaintPolicies, evidenceMaxBytes } from './complaint-policy';
import { ComplaintsService } from './complaints.service';

const uuid = new ParseUUIDPipe({ version: '4' });
const evidenceUpload = FileInterceptor('evidence', {
  limits: { fileSize: evidenceMaxBytes + 1, files: 1, fields: 6, fieldSize: 1024 },
});

@Controller('order-complaints')
@UseGuards(SessionGuard)
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get('policies')
  @Header('Cache-Control', 'no-store')
  policies() {
    return complaintPolicies();
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Req() request: AuthenticatedRequest) {
    return this.complaints.list(request.account.id);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(evidenceUpload)
  open(
    @Req() request: AuthenticatedRequest,
    @Body('requestId', uuid) requestId: string,
    @Body() form: Parameters<ComplaintsService['open']>[2],
    @UploadedFile() evidence?: { buffer: Buffer },
  ) {
    return this.complaints.open(request.account, requestId, form, evidence?.buffer);
  }

  @Post('gifts')
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(evidenceUpload)
  openGift(
    @Req() request: AuthenticatedRequest,
    @Body('requestId', uuid) requestId: string,
    @Body('giftId', uuid) giftId: string,
    @Body() form: Parameters<ComplaintsService['openGift']>[3],
    @UploadedFile() evidence?: { buffer: Buffer },
  ) {
    return this.complaints.openGift(request.account, requestId, giftId, form, evidence?.buffer);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  read(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.complaints.read(request.account, id);
  }

  @Get(':id/evidence/:evidenceId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async evidence(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Param('evidenceId', uuid) evidenceId: string,
  ) {
    const { fileName, contentType, content } = await this.complaints.readEvidence(request.account, id, evidenceId);
    const encodedName = encodeURIComponent(fileName).replace(/[!'()*]/g, (letter) =>
      '%' + letter.charCodeAt(0).toString(16).toUpperCase(),
    );
    return new StreamableFile(content, {
      type: contentType,
      disposition: `attachment; filename*=UTF-8''${encodedName}`,
    });
  }

  @Post(':id/evidence')
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(evidenceUpload)
  supplement(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body('requestId', uuid) requestId: string,
    @Body() form: Parameters<ComplaintsService['supplement']>[3],
    @UploadedFile() evidence?: { buffer: Buffer },
  ) {
    return this.complaints.supplement(request.account, id, requestId, form, evidence?.buffer);
  }

  @Post(':id/mock-review')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  review(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.complaints.mockReview(request.account, id);
  }

  @Post(':id/mock-request-evidence')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  requestEvidence(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.complaints.mockRequestEvidence(request.account, id);
  }

  @Post(':id/mock-decision')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  decide(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body('outcome') outcome: unknown,
  ) {
    return this.complaints.mockDecision(request.account, id, outcome);
  }
}
