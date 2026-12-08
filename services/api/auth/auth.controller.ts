import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthService } from './auth.service';

export function bearerToken(authorization: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '');
  if (!match) {
    throw new UnauthorizedException();
  }
  return match[1];
}

@Controller('auth/session')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  signIn(@Body('credential') credential: unknown) {
    return this.auth.signIn(credential);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  restore(@Headers('authorization') authorization?: string) {
    return this.auth.restore(bearerToken(authorization));
  }

  @Delete()
  @HttpCode(204)
  signOut(@Headers('authorization') authorization?: string) {
    return this.auth.signOut(bearerToken(authorization));
  }
}
