import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';

import { bearerToken } from './auth.controller';
import { Account, AuthService } from './auth.service';

export interface AuthenticatedRequest {
  headers: { authorization?: string };
  account: Account;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const { account } = await this.auth.restore(bearerToken(request.headers.authorization));
    request.account = account;
    return true;
  }
}
