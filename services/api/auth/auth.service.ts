import { createHash, randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { Database } from '../database';
import { AuthProvider } from './auth-provider';

export interface Account {
  id: string;
  role: 'customer' | 'support' | 'editor' | 'operator';
  displayName: string;
  savedItem: string;
  themeMode: 'light' | 'dark' | 'system';
  deletionRequestedAt: Date | null;
}

const accountFields = `a.id, a.role, a.display_name AS "displayName", a.saved_item AS "savedItem",
  a.theme_mode AS "themeMode", a.deletion_requested_at AS "deletionRequestedAt"`;
const activeSession = 'a.id = s.account_id AND s.token_hash = $1 AND s.expires_at > now()';

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: Database,
    private readonly provider: AuthProvider,
  ) {}

  async signIn(credential: unknown) {
    const identity = await this.provider.verify(credential);
    if (!identity) {
      throw new UnauthorizedException();
    }
    if (identity.provider === 'mock' && identity.subject.startsWith('demo-user-')) {
      const suffix = identity.subject.slice('demo-user-'.length).slice(0, 24);
      await this.database.query(
        `INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item, role)
         VALUES ($1, $2, $3, 'Sổ tay', 'customer')
         ON CONFLICT (auth_provider, auth_subject) DO NOTHING`,
        [identity.provider, identity.subject, `Thành viên thử ${suffix}`],
      );
    }
    const { rows: [account] } = await this.database.query<Account>(
      `SELECT ${accountFields}
       FROM accounts a
       WHERE auth_provider = $1 AND auth_subject = $2`,
      [identity.provider, identity.subject],
    );
    if (!account) {
      throw new UnauthorizedException();
    }

    const token = randomBytes(32).toString('base64url');
    await this.database.query(
      `INSERT INTO auth_sessions (token_hash, account_id, expires_at)
       VALUES ($1, $2, now() + interval '30 days')`,
      [hashToken(token), account.id],
    );
    return { token, account };
  }

  async restore(token: string) {
    const { rows: [account] } = await this.database.query<Account>(
      `SELECT ${accountFields}
       FROM auth_sessions s JOIN accounts a ON ${activeSession}`,
      [hashToken(token)],
    );
    if (!account) {
      throw new UnauthorizedException();
    }
    return { account };
  }

  async updateSettings(token: string, name: unknown, themeMode: unknown) {
    const displayName = typeof name === 'string' ? name.trim() : '';
    if (!displayName || displayName.length > 80 || displayName.includes('\0')) {
      throw new BadRequestException('Tên hiển thị phải có từ 1 đến 80 ký tự.');
    }
    if (themeMode !== 'light' && themeMode !== 'dark' && themeMode !== 'system') {
      throw new BadRequestException('Chế độ giao diện không hợp lệ.');
    }

    const { rows: [account] } = await this.database.query<Account>(
      `UPDATE accounts a
       SET display_name = $2, theme_mode = $3
       FROM auth_sessions s
       WHERE ${activeSession}
       RETURNING ${accountFields}`,
      [hashToken(token), displayName, themeMode],
    );
    if (!account) {
      throw new UnauthorizedException();
    }
    return { account };
  }

  async requestDeletion(token: string, credential: unknown) {
    const identity = await this.provider.verify(credential);
    if (identity) {
      const { rows: [account] } = await this.database.query<Account>(
        `UPDATE accounts a
         SET deletion_requested_at = COALESCE(a.deletion_requested_at, now())
         FROM auth_sessions s
         WHERE ${activeSession} AND a.auth_provider = $2 AND a.auth_subject = $3
         RETURNING ${accountFields}`,
        [hashToken(token), identity.provider, identity.subject],
      );
      if (account) {
        return { account };
      }
    }

    await this.restore(token);
    throw new ForbiddenException('Hãy xác thực lại bằng tài khoản đang đăng nhập.');
  }

  async signOut(token: string) {
    await this.database.query('DELETE FROM auth_sessions WHERE token_hash = $1', [
      hashToken(token),
    ]);
  }
}
