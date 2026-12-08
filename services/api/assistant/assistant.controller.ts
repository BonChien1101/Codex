import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import { AssistantService } from './assistant.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('overview')
  @Header('Cache-Control', 'no-store')
  getOverview() {
    return this.assistant.getOverview();
  }

  @Get('guides/:id')
  @Header('Cache-Control', 'no-store')
  getGuide(@Param('id') id: string) {
    return this.assistant.getGuide(id);
  }

  @Post('ask')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  ask(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Nội dung yêu cầu không hợp lệ.');
    }
    return this.assistant.ask(
      body as { question?: unknown; timeZone?: unknown; clientNow?: unknown },
      authorization,
    );
  }

  @Post('replay')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  replay(@Body() body: unknown) {
    if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body))) {
      throw new BadRequestException('Nội dung yêu cầu không hợp lệ.');
    }
    const questions =
      body && typeof body === 'object'
        ? (body as { questions?: unknown }).questions
        : undefined;
    return this.assistant.replay(questions);
  }

  @Get('actions/:id')
  @Header('Cache-Control', 'private, no-store')
  getActionProposal(
    @Param('id', uuid) id: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.assistant.getActionProposal(id, authorization);
  }

  @Post('actions/:id/confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  confirmActionProposal(
    @Param('id', uuid) id: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.assistant.confirmActionProposal(id, authorization);
  }

  @Post('actions/:id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  cancelActionProposal(
    @Param('id', uuid) id: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.assistant.cancelActionProposal(id, authorization);
  }

  @Post('actions/:id/mock-expire')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  mockExpireActionProposal(
    @Param('id', uuid) id: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.assistant.mockExpireActionProposal(id, authorization);
  }
}
