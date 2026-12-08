import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { bearerToken } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { CommunityService, imageMaxBytes } from './community.service';

const uuid = new ParseUUIDPipe({ version: '4' });
const imageUpload = FileInterceptor('image', {
  limits: { fileSize: imageMaxBytes + 1, files: 1, fields: 0 },
});

@Controller('community/posts')
export class CommunityController {
  constructor(
    private readonly community: CommunityService,
    private readonly auth: AuthService,
  ) {}

  private async viewer(authorization: string | undefined) {
    if (authorization === undefined) return null;
    return (await this.auth.restore(bearerToken(authorization))).account;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  feed() {
    return this.community.feed();
  }

  @Get('mine')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  mine(@Req() request: AuthenticatedRequest) {
    return this.community.mine(request.account);
  }

  @Get('saved')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard)
  saved(@Req() request: AuthenticatedRequest) {
    return this.community.saved(request.account);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async read(@Param('id', uuid) id: string, @Headers('authorization') authorization?: string) {
    return this.community.read(await this.viewer(authorization), id);
  }

  @Put(':id/vote')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  setVote(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body('value') value: unknown,
  ) {
    return this.community.setVote(request.account, id, value);
  }

  @Put(':id/bookmark')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  setBookmark(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body('saved') saved: unknown,
  ) {
    return this.community.setBookmark(request.account, id, saved);
  }

  @Put(':id/comments/:commentId')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  addComment(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Param('commentId', uuid) commentId: string,
    @Body('body') body: unknown,
  ) {
    return this.community.addComment(request.account, id, commentId, body);
  }

  @Post(':id/reports')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  report(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body('reason') reason: unknown,
  ) {
    return this.community.report(request.account, id, reason);
  }

  @Get(':id/share')
  @Header('Cache-Control', 'no-store')
  share(@Param('id', uuid) id: string) {
    return this.community.share(id);
  }

  @Put(':id')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  save(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body() body: Parameters<CommunityService['save']>[2],
  ) {
    return this.community.save(request.account, id, body);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  submit(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    return this.community.submit(request.account, id);
  }

  @Get(':id/image')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async image(@Param('id', uuid) id: string, @Headers('authorization') authorization?: string) {
    const image = await this.community.readImage(await this.viewer(authorization), id);
    return new StreamableFile(image.content, { type: image.type });
  }

  @Put(':id/image')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  @UseInterceptors(imageUpload)
  async uploadImage(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @UploadedFile() image?: { buffer: Buffer },
  ) {
    await this.community.uploadImage(request.account, id, image?.buffer);
  }

  @Delete(':id/image')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  async removeImage(@Req() request: AuthenticatedRequest, @Param('id', uuid) id: string) {
    await this.community.removeImage(request.account, id);
  }

  @Post(':id/mock-moderation')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  moderate(
    @Req() request: AuthenticatedRequest,
    @Param('id', uuid) id: string,
    @Body('status') status: unknown,
  ) {
    return this.community.moderate(request.account, id, status);
  }
}
