import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';

import { SmokeService } from './smoke.service';

@Controller()
export class SmokeController {
  constructor(private readonly smoke: SmokeService) {}

  @Get('health')
  async health() {
    const fixture = await this.smoke.getFixture();
    return { status: 'ok', fixture };
  }

  @Post('local/smoke')
  @HttpCode(202)
  enqueue() {
    return this.smoke.enqueue();
  }

  @Get('local/smoke/:id')
  jobStatus(@Param('id') id: string) {
    return this.smoke.jobStatus(id);
  }
}
