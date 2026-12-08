import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { PoolClient } from 'pg';

import { Account } from '../auth/auth.service';
import { Database } from '../database';

export const imageMaxBytes = 5 * 1024 * 1024;

interface PostInput {
  title?: unknown;
  body?: unknown;
  linkUrl?: unknown;
}

interface CommunityPost {
  id: string;
  authorName: string;
  title: string;
  body: string;
  linkUrl: string | null;
  status: 'draft' | 'pending' | 'published' | 'hidden';
  hasImage: boolean;
}

interface PostInteractions {
  score: number;
  viewerVote: number;
  saved: boolean;
  comments: { authorName: string; body: string }[];
}

interface PostReport {
  id: string;
  reporterName: string;
  reason: string;
  createdAt: string;
}

interface ModerationDecision {
  postId: string;
  postTitle: string;
  actorId: string;
  actorName: string;
  action: 'published' | 'hidden' | 'keep';
  reason: string;
  decidedAt: Date;
}

const postFields = `p.id, a.display_name AS "authorName", p.title, p.body, p.link_url AS "linkUrl",
  p.status, p.image_type IS NOT NULL AS "hasImage"`;
const posts = 'community_posts p JOIN accounts a ON a.id = p.author_id';
const visiblePost = `p.id = $1 AND (p.status = 'published' OR p.author_id = $2
  OR ($3::boolean AND p.status IN ('pending', 'hidden')))`;
const editablePost = "id = $1 AND author_id = $2 AND status = 'draft'";
const publishedPost = "id = $1 AND status = 'published'";
const interactionFields = `CASE WHEN p.status = 'published' THEN jsonb_build_object(
  'score', (SELECT COALESCE(SUM(v.value), 0) FROM community_post_votes v WHERE v.post_id = p.id),
  'viewerVote', COALESCE((SELECT v.value FROM community_post_votes v
    WHERE v.post_id = p.id AND v.account_id = $2), 0),
  'saved', EXISTS (SELECT 1 FROM community_post_bookmarks b
    WHERE b.post_id = p.id AND b.account_id = $2),
  'comments', (SELECT COALESCE(jsonb_agg(
    jsonb_build_object('authorName', author.display_name, 'body', c.body)
    ORDER BY c.created_at, c.id, c.author_id), '[]'::jsonb)
    FROM community_post_comments c JOIN accounts author ON author.id = c.author_id
    WHERE c.post_id = p.id)
) END AS interactions`;

function readText(value: unknown, limit: number, label: string) {
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) {
    throw new BadRequestException(`${label} phải là văn bản tối đa ${limit} ký tự.`);
  }
  return value.trim();
}

function readReason(input: unknown) {
  const reason = readText(input, 500, 'Lý do');
  if (!reason) throw new BadRequestException('Nhập lý do.');
  return reason;
}

function readLink(value: unknown) {
  const link = readText(value ?? '', 2048, 'Liên kết');
  if (!link) return null;

  const url = URL.canParse(link) ? new URL(link) : null;
  if (!url || !/^https?:\/\//i.test(link) || /[\u0000-\u0020\u007f\\]/.test(link)
      || url.username || url.password || url.href.length > 2048) {
    throw new BadRequestException('Nhập liên kết HTTP hoặc HTTPS hợp lệ.');
  }
  return url.href;
}

function imageType(bytes: Buffer) {
  if (bytes.length > imageMaxBytes) {
    throw new PayloadTooLargeException('Ảnh phải có dung lượng tối đa 5 MiB.');
  }
  const signature = bytes.subarray(0, 8).toString('hex');
  if (signature === '89504e470d0a1a0a') return 'image/png';
  if (signature.startsWith('ffd8ff')) return 'image/jpeg';
  throw new BadRequestException('Chọn một ảnh JPG hoặc PNG hợp lệ.');
}

@Injectable()
export class CommunityService {
  constructor(private readonly database: Database) {}

  async feed() {
    const { rows } = await this.database.query<CommunityPost>(
      `SELECT ${postFields} FROM ${posts}
       WHERE p.status = 'published' ORDER BY p.published_at DESC, p.id DESC`,
    );
    return { posts: rows };
  }

  async mine(account: Account) {
    const { rows } = await this.database.query<CommunityPost>(
      `SELECT ${postFields} FROM ${posts}
       WHERE p.author_id = $1 ORDER BY p.updated_at DESC, p.id DESC`,
      [account.id],
    );
    return { posts: rows };
  }

  async saved(account: Account) {
    const { rows } = await this.database.query<CommunityPost>(
      `SELECT ${postFields} FROM ${posts}
       JOIN community_post_bookmarks b ON b.post_id = p.id
       WHERE b.account_id = $1 AND p.status = 'published' ORDER BY b.saved_at DESC, p.id DESC`,
      [account.id],
    );
    return { posts: rows };
  }

  async read(account: Account | null, id: string) {
    const { rows: [post] } = await this.database.query<
      CommunityPost & { interactions: PostInteractions | null }
    >(
      `SELECT ${postFields}, ${interactionFields} FROM ${posts} WHERE ${visiblePost}`,
      [id, account?.id ?? null, account?.role === 'support'],
    );
    if (!post) throw new NotFoundException();
    return post;
  }

  async setVote(account: Account, id: string, value: unknown) {
    if (value !== -1 && value !== 0 && value !== 1) {
      throw new BadRequestException('Phiếu bình chọn phải là -1, 0 hoặc 1.');
    }
    await this.withPublishedPost(id, (client) => value === 0
      ? client.query(
        'DELETE FROM community_post_votes WHERE post_id = $1 AND account_id = $2',
        [id, account.id],
      )
      : client.query(
        `INSERT INTO community_post_votes (post_id, account_id, value) VALUES ($1, $2, $3)
         ON CONFLICT (post_id, account_id) DO UPDATE SET value = EXCLUDED.value`,
        [id, account.id, value],
      ));
  }

  async setBookmark(account: Account, id: string, saved: unknown) {
    if (typeof saved !== 'boolean') {
      throw new BadRequestException('Chọn lưu hoặc bỏ lưu bài.');
    }
    await this.withPublishedPost(id, (client) => saved
      ? client.query(
        `INSERT INTO community_post_bookmarks (account_id, post_id) VALUES ($1, $2)
         ON CONFLICT (account_id, post_id) DO NOTHING`,
        [account.id, id],
      )
      : client.query(
        'DELETE FROM community_post_bookmarks WHERE account_id = $1 AND post_id = $2',
        [account.id, id],
      ));
  }

  async addComment(account: Account, id: string, commentId: string, input: unknown) {
    const body = readText(input, 1000, 'Bình luận');
    if (!body) throw new BadRequestException('Nhập nội dung bình luận.');
    await this.withPublishedPost(id, (client) => client.query(
      `INSERT INTO community_post_comments (post_id, author_id, id, body)
       VALUES ($1, $2, $3, $4) ON CONFLICT (post_id, author_id, id) DO NOTHING`,
      [id, account.id, commentId, body],
    ));
  }

  async report(account: Account, id: string, input: unknown) {
    const reason = readReason(input);
    await this.withPublishedPost(id, (client) => client.query(
      `INSERT INTO community_post_reports (post_id, reporter_id, reason)
       VALUES ($1, $2, $3) ON CONFLICT (post_id, reporter_id) DO NOTHING`,
      [id, account.id, reason],
    ));
  }

  async share(id: string) {
    const { rows: [post] } = await this.database.query<{ id: string }>(
      `SELECT id FROM community_posts WHERE ${publishedPost}`, [id],
    );
    if (!post) throw new NotFoundException();
    return { path: `/community/posts/${post.id}` };
  }

  private async withPublishedPost(id: string, write: (client: PoolClient) => Promise<unknown>) {
    await this.transaction(async (client) => {
      // Keep the post public for the duration of the interaction write.
      const result = await client.query(
        `SELECT id FROM community_posts WHERE ${publishedPost} FOR SHARE`, [id],
      );
      if (!result.rowCount) throw new NotFoundException();
      await write(client);
    });
  }

  private async transaction(work: (client: PoolClient) => Promise<void>) {
    const client = await this.database.connect();
    try {
      await client.query('BEGIN');
      await work(client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async readOwn(account: Account, id: string) {
    const { rows: [post] } = await this.database.query<CommunityPost>(
      `SELECT ${postFields} FROM ${posts} WHERE p.id = $1 AND p.author_id = $2`,
      [id, account.id],
    );
    if (!post) throw new NotFoundException();
    return post;
  }

  async save(account: Account, id: string, input: PostInput) {
    const title = readText(input?.title, 120, 'Tiêu đề');
    const body = readText(input?.body, 5000, 'Nội dung');
    const link = readLink(input?.linkUrl);
    const { rowCount } = await this.database.query(
      `INSERT INTO community_posts (id, author_id, title, body, link_url)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE
         SET title = EXCLUDED.title, body = EXCLUDED.body, link_url = EXCLUDED.link_url,
           updated_at = now()
       WHERE community_posts.author_id = $2 AND community_posts.status = 'draft'`,
      [id, account.id, title, body, link],
    );
    const post = await this.readOwn(account, id);
    if (!rowCount) throw new ConflictException('Bài này đã được gửi duyệt.');
    return post;
  }

  async submit(account: Account, id: string) {
    await this.database.query(
      `UPDATE community_posts SET status = 'pending', updated_at = now()
       WHERE ${editablePost} AND title <> '' AND body <> ''`,
      [id, account.id],
    );
    const post = await this.readOwn(account, id);
    if (post.status === 'draft') {
      throw new BadRequestException('Nhập tiêu đề và nội dung trước khi gửi duyệt.');
    }
    return post;
  }

  async uploadImage(account: Account, id: string, bytes: Buffer | undefined) {
    if (!bytes) throw new BadRequestException('Chọn một ảnh JPG hoặc PNG hợp lệ.');
    await this.updateImage(account, id, imageType(bytes), bytes);
  }

  removeImage(account: Account, id: string) {
    return this.updateImage(account, id, null, null);
  }

  private async updateImage(account: Account, id: string, type: string | null, bytes: Buffer | null) {
    const { rowCount } = await this.database.query(
      `UPDATE community_posts SET image_type = $3, image_content = $4, updated_at = now()
       WHERE ${editablePost}`,
      [id, account.id, type, bytes],
    );
    if (!rowCount) {
      await this.readOwn(account, id);
      throw new ConflictException('Bài này đã được gửi duyệt.');
    }
  }

  async readImage(account: Account | null, id: string) {
    const { rows: [image] } = await this.database.query<{ type: string; content: Buffer }>(
      `SELECT p.image_type AS type, p.image_content AS content FROM community_posts p
       WHERE ${visiblePost} AND p.image_type IS NOT NULL`,
      [id, account?.id ?? null, account?.role === 'support'],
    );
    if (!image) throw new NotFoundException();
    return image;
  }

  private requireModerator(account: Account) {
    if (account.role !== 'support') throw new ForbiddenException();
  }

  async moderationQueue(account: Account) {
    this.requireModerator(account);
    const { rows } = await this.database.query<CommunityPost & { reports: PostReport[] }>(
      `SELECT ${postFields}, r.reports FROM ${posts}
       LEFT JOIN LATERAL (
         SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'reporterName', reporter.display_name,
           'reason', r.reason, 'createdAt', r.created_at) ORDER BY r.created_at, r.id), '[]'::jsonb) AS reports,
           min(r.created_at) AS oldest_report
         FROM community_post_reports r JOIN accounts reporter ON reporter.id = r.reporter_id
         WHERE r.post_id = p.id AND r.decision_id IS NULL
       ) r ON p.status = 'published'
       WHERE p.status = 'pending' OR (p.status = 'published' AND r.oldest_report IS NOT NULL)
       ORDER BY COALESCE(r.oldest_report, p.updated_at), p.id`,
    );
    return { posts: rows.map((post) => ({ ...post, reports: post.reports ?? [] })) };
  }

  async moderationHistory(account: Account) {
    this.requireModerator(account);
    const { rows } = await this.database.query<ModerationDecision>(
      `SELECT d.post_id AS "postId", p.title AS "postTitle", d.actor_id AS "actorId",
         d.actor_name AS "actorName", d.action, d.reason, d.decided_at AS "decidedAt"
       FROM community_moderation_decisions d JOIN community_posts p ON p.id = d.post_id
       ORDER BY d.decided_at DESC, d.id DESC`,
    );
    return { decisions: rows };
  }

  async decide(account: Account, id: string, action: unknown, reasonInput: unknown, reportIds: unknown) {
    this.requireModerator(account);
    if (action !== 'published' && action !== 'hidden' && action !== 'keep') {
      throw new BadRequestException('Chọn công khai, giữ công khai hoặc ẩn bài.');
    }
    if (!Array.isArray(reportIds) || reportIds.some((reportId) => typeof reportId !== 'string')) {
      throw new BadRequestException('Danh sách báo cáo không hợp lệ.');
    }
    await this.recordDecision(account, id, action, readReason(reasonInput), [...reportIds].sort());
  }

  async moderate(account: Account, id: string, status: unknown) {
    this.requireModerator(account);
    if (status !== 'published' && status !== 'hidden') {
      throw new BadRequestException('Chọn công khai hoặc ẩn bài.');
    }
    await this.recordDecision(account, id, status, 'Kiểm duyệt trên môi trường mẫu.');
    return this.read(account, id);
  }

  private async recordDecision(
    account: Account,
    id: string,
    action: ModerationDecision['action'],
    reason: string,
    expectedReportIds?: string[],
  ) {
    await this.transaction(async (client) => {
      const { rows: [post] } = await client.query<Pick<CommunityPost, 'status'>>(
        "SELECT status FROM community_posts WHERE id = $1 AND status <> 'draft' FOR UPDATE", [id],
      );
      if (!post) throw new NotFoundException();
      if (!expectedReportIds && post.status === action) return;

      const { rows: reports } = await client.query<{ id: string }>(
        'SELECT id FROM community_post_reports WHERE post_id = $1 AND decision_id IS NULL ORDER BY id', [id],
      );
      if (expectedReportIds && (reports.length !== expectedReportIds.length ||
          reports.some((report, index) => report.id !== expectedReportIds[index]))) {
        throw new ConflictException('Báo cáo đã thay đổi. Hãy làm mới hàng đợi.');
      }

      const reviewingSubmission = post.status === 'pending' && action !== 'keep';
      const resolvingReports = post.status === 'published' && action !== 'published' && reports.length > 0;
      const mockHide = !expectedReportIds && post.status === 'published' && action === 'hidden';
      if (!reviewingSubmission && !resolvingReports && !mockHide) {
        throw new ConflictException('Không thể duyệt bài từ trạng thái hiện tại.');
      }

      if (action !== 'keep') {
        await client.query(
          `UPDATE community_posts SET status = $2, updated_at = now(),
             published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END
           WHERE id = $1`, [id, action],
        );
      }
      const { rows: [decision] } = await client.query<{ id: string }>(
        `INSERT INTO community_moderation_decisions (post_id, actor_id, actor_name, action, reason)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id, account.id, account.displayName, action, reason],
      );
      await client.query(
        'UPDATE community_post_reports SET decision_id = $2 WHERE post_id = $1 AND decision_id IS NULL',
        [id, decision.id],
      );
    });
  }
}
