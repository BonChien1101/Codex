import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import {
   communityEvidenceMaxBytes,
  CommunityMissionsService,
  EvidenceUploadForm,
} from './community-missions.service';

const evidenceUpload = FileInterceptor('evidence', {
  limits: {
    fileSize: communityEvidenceMaxBytes + 1,
    files: 1,
    fields: 6,
    fieldSize: 2048,
  },
});

@Controller('loyalty/community-missions')
@UseGuards(SessionGuard)
export class CommunityMissionsController {
  constructor(private readonly communityMissions: CommunityMissionsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@Req() request: AuthenticatedRequest) {
    return this.communityMissions.status(request.account.id);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.communityMissions.createMission(request.account, body);
  }

  @Get('review-queue')
  @Header('Cache-Control', 'private, no-store')
  reviewQueue(@Req() request: AuthenticatedRequest) {
    return this.communityMissions.reviewQueue(request.account);
  }

  @Post('mock-rule')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockRule(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.communityMissions.configureMockRule(request.account, body);
  }

  @Get('claims/:claimId')
  @Header('Cache-Control', 'private, no-store')
  readClaim(
    @Req() request: AuthenticatedRequest,
    @Param('claimId') claimId: string,
  ) {
    return this.communityMissions.readClaim(request.account, claimId);
  }

  @Post('claims/:claimId/evidence')
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(evidenceUpload)
  uploadEvidence(
    @Req() request: AuthenticatedRequest,
    @Param('claimId') claimId: string,
    @Body() form: EvidenceUploadForm,
    @UploadedFile() evidence?: { buffer: Buffer },
  ) {
    return this.communityMissions.uploadEvidence(
      request.account,
      claimId,
      form,
      evidence?.buffer,
    );
  }

  @Get('claims/:claimId/evidence/:evidenceId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async downloadEvidence(
    @Req() request: AuthenticatedRequest,
    @Param('claimId') claimId: string,
    @Param('evidenceId') evidenceId: string,
  ) {
    const { fileName, contentType, content } = await this.communityMissions.readEvidence(
      request.account,
      claimId,
      evidenceId,
    );
    const encodedName = encodeURIComponent(fileName).replace(
      /[!'()*]/g,
      (letter) => '%' + letter.charCodeAt(0).toString(16).toUpperCase(),
    );
    return new StreamableFile(content, {
      type: contentType,
      disposition: `attachment; filename*=UTF-8''${encodedName}`,
    });
  }

  @Post('claims/:claimId/mock-review')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockReview(
    @Req() request: AuthenticatedRequest,
    @Param('claimId') claimId: string,
  ) {
    return this.communityMissions.mockReview(request.account, claimId);
  }

  @Post('claims/:claimId/mock-request-evidence')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockRequestEvidence(
    @Req() request: AuthenticatedRequest,
    @Param('claimId') claimId: string,
    @Body() body: unknown,
  ) {
    return this.communityMissions.mockRequestEvidence(request.account, claimId, body);
  }

  @Post('claims/:claimId/mock-decision')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockDecision(
    @Req() request: AuthenticatedRequest,
    @Param('claimId') claimId: string,
    @Body() body: unknown,
  ) {
    return this.communityMissions.mockDecision(request.account, claimId, body);
  }

  @Post(':missionId/claim')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  claimMission(
    @Req() request: AuthenticatedRequest,
    @Param('missionId') missionId: string,
  ) {
    return this.communityMissions.claimMission(request.account, missionId);
  }
}

