import { Client } from 'pg';

import { seedReconciliationFixtures } from './reconciliation/reconciliation-seed-fixtures';

async function seedHome() {
  const url = process.env.DATABASE_URL ?? '';
  const useSsl =
    process.env.DATABASE_SSL === 'true' ||
    /[?&]sslmode=(require|verify-full|verify-ca)\b/i.test(url);
  const client = new Client({
    connectionString: url || undefined,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(`
      INSERT INTO marketplaces (id, name, sort_order) VALUES
        ('shopee', 'Shopee', 1),
        ('lazada', 'Lazada', 2),
        ('tiktok-shop', 'TikTok Shop', 3)
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO categories (id, name, sort_order) VALUES
        ('home', 'Nhà cửa', 1),
        ('tech', 'Công nghệ', 2),
        ('beauty', 'Làm đẹp', 3),
        ('fashion', 'Thời trang', 4)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO offers (
        id, kind, title, description, marketplace_id, category_id,
        price_vnd, voucher_code, starts_at, expires_at, sort_order
      ) VALUES
        ('thermos', 'deal', 'Bình giữ nhiệt', 'Bình inox 500 ml',
          'shopee', 'home', 159000, NULL, CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 1),
        ('earbuds', 'deal', 'Tai nghe Bluetooth', 'Hộp sạc USB-C kèm tai nghe',
          'lazada', 'tech', 299000, NULL, CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 2),
        ('sunscreen', 'deal', 'Kem chống nắng SPF 50', 'Tuýp 50 ml',
          'tiktok-shop', 'beauty', 129000, NULL, CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 3),
        ('tote', 'deal', 'Túi tote canvas', 'Túi vải có ngăn trong',
          'shopee', 'fashion', 89000, NULL, CURRENT_TIMESTAMP - INTERVAL '97 days', CURRENT_TIMESTAMP - INTERVAL '7 days', 4),
        ('home-20k', 'voucher', 'Giảm 20.000 ₫ đồ gia dụng', 'Đơn từ 199.000 ₫',
          'shopee', 'home', NULL, 'NOTI20K', CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 5),
        ('tech-50k', 'voucher', 'Giảm 50.000 ₫ phụ kiện', 'Đơn từ 399.000 ₫',
          'lazada', 'tech', NULL, 'NOTI50K', CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 6),
        ('fashion-30k', 'voucher', 'Giảm 30.000 ₫ thời trang', 'Đơn từ 249.000 ₫',
          'tiktok-shop', 'fashion', NULL, 'NOTI30K', CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 7),
        ('beauty-10k', 'voucher', 'Giảm 10.000 ₫ mỹ phẩm', 'Đơn từ 99.000 ₫',
          'tiktok-shop', 'beauty', NULL, 'NOTI10K', CURRENT_TIMESTAMP - INTERVAL '92 days', CURRENT_TIMESTAMP - INTERVAL '2 days', 8)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO offers (
        id, kind, title, description, marketplace_id, category_id,
        price_vnd, starts_at, expires_at, sort_order, hidden
      ) VALUES
        (
          'hidden-deal', 'deal', 'Deal mẫu đã ẩn', 'Ưu đãi không còn được công khai',
          'shopee', 'home', 99000, CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', 0, true
        ),
        (
          'scheduled-flash-deal', 'deal', 'Đèn bàn học chống cận mẫu',
          'Đèn LED 3 chế độ ánh sáng hẹn giờ mở khung sale mẫu',
          'shopee', 'home', 179000, CURRENT_TIMESTAMP + INTERVAL '14 days', CURRENT_TIMESTAMP + INTERVAL '104 days', 10, false
        )
      ON CONFLICT (id) DO NOTHING;

      UPDATE offers o
      SET terms = COALESCE(o.terms, details.terms),
        image_asset = COALESCE(o.image_asset, details.image_asset),
        video_asset = COALESCE(o.video_asset, details.video_asset)
      FROM (VALUES
        ('thermos', 'Áp dụng cho bình inox 500 ml tại gian hàng Shopee tham gia.',
          'assets/offers/thermos.jpg', 'assets/offers/thermos.mp4'),
        ('earbuds', 'Áp dụng cho bộ tai nghe kèm hộp sạc USB-C.', NULL, NULL),
        ('sunscreen', 'Áp dụng cho tuýp 50 ml tại gian hàng TikTok Shop tham gia.', NULL, NULL),
        ('tote', 'Áp dụng cho túi tote canvas có ngăn trong.', NULL, NULL),
        ('home-20k', 'Áp dụng cho đơn đồ gia dụng từ 199.000 ₫, mỗi tài khoản dùng một lần.', NULL, NULL),
        ('tech-50k', 'Áp dụng cho đơn phụ kiện từ 399.000 ₫, mỗi tài khoản dùng một lần.', NULL, NULL),
        ('fashion-30k', 'Áp dụng cho đơn thời trang từ 249.000 ₫, mỗi tài khoản dùng một lần.', NULL, NULL),
        ('beauty-10k', 'Áp dụng cho đơn mỹ phẩm từ 99.000 ₫, mỗi tài khoản dùng một lần.', NULL, NULL),
        ('scheduled-flash-deal', 'Áp dụng cho đèn LED chống cận tại gian hàng Shopee tham gia khi tới lịch mở.', NULL, NULL)
      ) AS details(id, terms, image_asset, video_asset)
      WHERE o.id = details.id AND (
        o.terms IS NULL
        OR (o.image_asset IS NULL AND details.image_asset IS NOT NULL)
        OR (o.video_asset IS NULL AND details.video_asset IS NOT NULL)
      );

      UPDATE offers o SET affiliate_url = links.url
      FROM (VALUES
        ('thermos', 'https://shopee.vn/product/1001/2001'),
        ('earbuds', 'https://www.lazada.vn/products/noti-tai-nghe-i2002.html'),
        ('sunscreen', 'https://www.tiktok.com/shop/pdp/noti-kem-chong-nang/2003'),
        ('tote', 'https://shopee.vn/product/1001/2004'),
        ('hidden-deal', 'https://shopee.vn/product/1001/2005'),
        ('scheduled-flash-deal', 'https://shopee.vn/product/1001/2006')
      ) AS links(id, url)
      WHERE o.id = links.id AND o.affiliate_url IS NULL;

      INSERT INTO voucher_rewards (id, title, terms, points_cost, stock, expires_at) VALUES
        ('demo-voucher-20k', 'Voucher mẫu 20.000 ₫', 'Dùng một lần cho đơn mẫu từ 99.000 ₫.',
          60, 1, CURRENT_TIMESTAMP + INTERVAL '90 days'),
        ('demo-voucher-50k', 'Voucher mẫu 50.000 ₫', 'Dùng một lần cho đơn mẫu từ 249.000 ₫.',
          100, 0, CURRENT_TIMESTAMP + INTERVAL '90 days'),
        ('demo-voucher-100k', 'Voucher mẫu 100.000 ₫', 'Dùng một lần cho đơn mẫu từ 499.000 ₫.',
          500, 3, CURRENT_TIMESTAMP + INTERVAL '90 days')
      ON CONFLICT (id) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO voucher_rewards (id, kind, title, terms, points_cost, stock, expires_at) VALUES
        ('demo-phone-card-20k', 'phone_card', 'Thẻ điện thoại mẫu 20.000 ₫',
          'Nhận mã thẻ và hướng dẫn nạp minh họa.', 40, 10, CURRENT_TIMESTAMP + INTERVAL '90 days'),
        ('demo-physical-gift', 'physical', 'Túi vải Noti mẫu',
          'Giao giả lập đến địa chỉ kiểm thử có sẵn.', 70, 10, CURRENT_TIMESTAMP + INTERVAL '90 days')
      ON CONFLICT (id) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO community_posts (id, author_id, title, body, status, published_at)
      SELECT '6486955d-f23d-4eda-896f-231531aa45d7', id, 'Kinh nghiệm canh ưu đãi',
        'Kiểm tra giá sau khi áp mã và phí vận chuyển trước khi đặt hàng.', 'published', now()
      FROM accounts WHERE auth_provider = 'mock' AND auth_subject = 'demo-b'
      ON CONFLICT (id) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO loyalty_checkin_rules (id, campaign_key, version, title, time_zone, daily_points, active)
      VALUES (
        '0195f000-0000-7000-8000-000000000025',
        'daily-checkin',
        1,
        'Điểm danh tuần Noti',
        'Asia/Ho_Chi_Minh',
        ARRAY[10, 15, 20, 25, 30, 35, 50],
        NOT EXISTS (
          SELECT 1 FROM loyalty_checkin_rules WHERE campaign_key = 'daily-checkin' AND active
        )
      )
      ON CONFLICT (campaign_key, version) DO NOTHING;

      INSERT INTO loyalty_rule_tiers (rule_id, tier_key, name, min_points, bonus_points, benefits)
      VALUES
        ('0195f000-0000-7000-8000-000000000025', 'bronze', 'Đồng', 0, 0,
          'Nhận điểm cơ bản theo từng mốc ngày điểm danh trong tuần.'),
        ('0195f000-0000-7000-8000-000000000025', 'silver', 'Bạc', 100, 5,
          'Cộng thêm 5 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.'),
        ('0195f000-0000-7000-8000-000000000025', 'gold', 'Vàng', 250, 15,
          'Cộng thêm 15 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.')
      ON CONFLICT (rule_id, tier_key) DO NOTHING;

      INSERT INTO loyalty_mission_rules (id, campaign_key, version, title, time_zone, active)
      VALUES (
        '0195f000-0000-7000-8000-000000000026',
        'daily-missions',
        1,
        'Nhiệm vụ hằng ngày Noti',
        'Asia/Ho_Chi_Minh',
        NOT EXISTS (
          SELECT 1 FROM loyalty_mission_rules WHERE campaign_key = 'daily-missions' AND active
        )
      )
      ON CONFLICT (campaign_key, version) DO NOTHING;

      INSERT INTO loyalty_mission_definitions (
        rule_id, mission_key, sort_order, title, description,
        event_kind, target_count, min_order_points, reward_points
      )
      VALUES
        (
          '0195f000-0000-7000-8000-000000000026',
          'deal-explorer',
          1,
          'Khám phá 2 deal còn hạn',
          'Mở xem chi tiết 2 deal khác nhau còn hiệu lực trong ngày chiến dịch.',
          'deal_view',
          2,
          0,
          20
        ),
        (
          '0195f000-0000-7000-8000-000000000026',
          'qualifying-order',
          2,
          'Đơn mua đủ chuẩn trong ngày',
          'Có 1 đơn mua khớp lượt nhấp được sàn đối soát duyệt từ 100 điểm trở lên trong ngày chiến dịch.',
          'qualifying_order',
          1,
          100,
          35
        )
      ON CONFLICT (rule_id, mission_key) DO NOTHING;

      INSERT INTO loyalty_community_mission_rules (
        id, campaign_key, version, title, time_zone,
        allow_member_create, member_reward_points, max_claims_limit, supplement_hours, active
      )
      VALUES (
        '0195f000-0000-7000-8000-000000000027',
        'community-missions',
        1,
        'Nhiệm vụ cộng đồng Noti',
        'Asia/Ho_Chi_Minh',
        true,
        25,
        50,
        24,
        NOT EXISTS (
          SELECT 1 FROM loyalty_community_mission_rules WHERE campaign_key = 'community-missions' AND active
        )
      )
      ON CONFLICT (campaign_key, version) DO NOTHING;

      INSERT INTO loyalty_community_missions (
        id, campaign_key, rule_id, rule_version,
        title, description, requirements, reference_url,
        reward_points, max_claims, starts_at, expires_at
      )
      VALUES
        (
          '0195f000-0000-7000-8000-000000000101',
          'community-missions',
          '0195f000-0000-7000-8000-000000000027',
          1,
          'Kiểm tra mã giảm giá Shopee Mall',
          'Áp thử mã giảm giá tại giỏ hàng Shopee và gửi ảnh hoặc video màn hình hiển thị mức giảm thực tế.',
          'Đính kèm ảnh JPG/PNG hoặc video MP4 tối đa 5 MiB thể hiện rõ tên sản phẩm, mã áp dụng và mức giảm.',
          'https://shopee.vn/product/1001/2001',
          45,
          20,
          CURRENT_TIMESTAMP - INTERVAL '1 day',
          CURRENT_TIMESTAMP + INTERVAL '60 days'
        ),
        (
          '0195f000-0000-7000-8000-000000000102',
          'community-missions',
          '0195f000-0000-7000-8000-000000000027',
          1,
          'Quay video hoặc chụp ảnh xác nhận deal Lazada',
          'Chia sẻ ảnh chụp hoặc video ngắn kiểm tra tình trạng ưu đãi tai nghe trên Lazada để cộng đồng tham khảo.',
          'Đính kèm ảnh JPG/PNG hoặc video MP4 tối đa 5 MiB quay rõ trang ưu đãi hoặc sản phẩm thực tế.',
          'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
          60,
          20,
          CURRENT_TIMESTAMP - INTERVAL '1 day',
          CURRENT_TIMESTAMP + INTERVAL '60 days'
        ),
        (
          '0195f000-0000-7000-8000-000000000103',
          'community-missions',
          '0195f000-0000-7000-8000-000000000027',
          1,
          'Xác minh deal túi tote cuối tuần',
          'Kiểm tra giá sau ưu đãi cho mẫu túi tote canvas đợt cuối tuần trước.',
          'Ảnh chụp màn hình trang sản phẩm kèm thời gian kiểm tra.',
          'https://shopee.vn/product/1001/2004',
          30,
          10,
          CURRENT_TIMESTAMP - INTERVAL '10 days',
          CURRENT_TIMESTAMP - INTERVAL '2 days'
        )
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item, role)
      VALUES
        ('mock', 'demo-c', 'Tài khoản C', 'Bàn phím', 'customer'),
        ('mock', 'demo-editor', 'Biên tập viên mẫu', '', 'editor'),
        ('mock', 'demo-operator', 'Vận hành mẫu', '', 'operator')
      ON CONFLICT (auth_provider, auth_subject) DO NOTHING;

      INSERT INTO loyalty_referral_rules (
        id, campaign_key, version, title, time_zone,
        target_orders, min_order_points, completion_hours,
        inviter_reward_points, invitee_reward_points, max_referrals_per_inviter, active
      )
      VALUES (
        '0195f000-0000-7000-8000-000000000028',
        'friend-referrals',
        1,
        'Giới thiệu bạn bè Noti',
        'Asia/Ho_Chi_Minh',
        1,
        100,
        168,
        50,
        30,
        50,
        NOT EXISTS (
          SELECT 1 FROM loyalty_referral_rules WHERE campaign_key = 'friend-referrals' AND active
        )
      )
      ON CONFLICT (campaign_key, version) DO NOTHING;

      INSERT INTO loyalty_referral_codes (
        id, campaign_key, owner_id, code, rule_id, rule_version, starts_at, expires_at
      )
      VALUES (
        '0195f000-0000-7000-8000-000000000201',
        'friend-referrals',
        NULL,
        'NOTI-HET-HAN',
        '0195f000-0000-7000-8000-000000000028',
        1,
        CURRENT_TIMESTAMP - INTERVAL '14 days',
        CURRENT_TIMESTAMP - INTERVAL '2 days'
      )
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO loyalty_deal_share_campaigns (
        key, title, description, enabled, sort_order
      )
      VALUES
        (
          'bang-vang-dot-1',
          'Bảng vàng chia sẻ deal Đợt 1',
          'Chia sẻ liên kết deal còn hạn cho bạn bè đặt đơn hợp lệ để nhận điểm khả dụng và đua thứ hạng Bảng vàng.',
          true,
          1
        ),
        (
          'bang-vang-dot-mau-tat',
          'Chiến dịch chia sẻ Flash Sale mẫu',
          'Chiến dịch mẫu ở trạng thái đang tắt để kiểm thử điều kiện bật/tắt chiến dịch chia sẻ deal.',
          false,
          2
        )
      ON CONFLICT (key) DO NOTHING;

      INSERT INTO loyalty_deal_share_rules (
        id, campaign_key, version, time_zone,
        min_order_points, sharer_reward_points, attribution_hours, max_rewarded_orders_per_sharer, active
      )
      VALUES
        (
          '0195f000-0000-7000-8000-000000000029',
          'bang-vang-dot-1',
          1,
          'Asia/Ho_Chi_Minh',
          100,
          40,
          72,
          50,
          NOT EXISTS (
            SELECT 1 FROM loyalty_deal_share_rules WHERE campaign_key = 'bang-vang-dot-1' AND active
          )
        ),
        (
          '0195f000-0000-7000-8000-000000000030',
          'bang-vang-dot-mau-tat',
          1,
          'Asia/Ho_Chi_Minh',
          80,
          25,
          48,
          20,
          NOT EXISTS (
            SELECT 1 FROM loyalty_deal_share_rules WHERE campaign_key = 'bang-vang-dot-mau-tat' AND active
          )
        )
      ON CONFLICT (campaign_key, version) DO NOTHING;

      INSERT INTO loyalty_deal_share_links (
        id, campaign_key, sharer_id, offer_id, code, rule_id, rule_version
      )
      VALUES (
        '0195f000-0000-7000-8000-000000000301',
        'bang-vang-dot-mau-tat',
        NULL,
        'thermos',
        'SHARE-TAT-MAU',
        '0195f000-0000-7000-8000-000000000030',
        1
      )
      ON CONFLICT (id) DO UPDATE SET offer_id = COALESCE(loyalty_deal_share_links.offer_id, EXCLUDED.offer_id);

      INSERT INTO loyalty_reward_events (
        key, title, description, game_kind, approval_status, mechanism_note,
        enabled, sort_order, starts_at, ends_at
      )
      VALUES
        (
          'vong-quay-san-sale-mau',
          'Vòng quay săn sale mẫu',
          'Mini-game quay thưởng hằng ngày dùng thể lệ mẫu được duyệt cho bản thử, trả kết quả mock tái lập được và ghi điểm khả dụng vào Ví điểm.',
          'spin_wheel',
          'approved_sample',
          'Áp dụng thể lệ mẫu được duyệt cho bản thử (2 lượt mỗi ngày theo múi giờ chiến dịch, kết quả mock tái lập được).',
          true,
          1,
          CURRENT_TIMESTAMP - INTERVAL '30 days',
          CURRENT_TIMESTAMP + INTERVAL '90 days'
        ),
        (
          'lac-hop-qua-cuoi-tuan-mau',
          'Lắc hộp quà cuối tuần mẫu',
          'Sự kiện mini-game mẫu đã kết thúc kỳ tham gia để kiểm thử tái lập ca hết kỳ không phát sinh lượt chơi hay điểm thưởng mới.',
          'lucky_shake',
          'approved_sample',
          'Áp dụng thể lệ mẫu được duyệt cho bản thử; kỳ tham gia của đợt mẫu này đã kết thúc.',
          true,
          2,
          CURRENT_TIMESTAMP - INTERVAL '45 days',
          CURRENT_TIMESTAMP - INTERVAL '15 days'
        ),
        (
          'tui-than-tai',
          'Túi Thần Tài',
          'Chương trình Túi Thần Tài ghi nhận từ bản tham chiếu, hiện giữ trạng thái chờ đối chiếu cơ chế trước khi mở thể lệ thật.',
          'fortune_bag',
          'pending_mechanism_check',
          'Cơ chế nguồn lượt chơi, lịch mở, hạn mức tồn thưởng và cách trao giải của Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật.',
          false,
          3,
          NULL,
          NULL
        )
      ON CONFLICT (key) DO NOTHING;

      INSERT INTO loyalty_reward_event_rules (
        id, event_key, version, title, time_zone, turns_per_day, active
      )
      VALUES
        (
          '0195f000-0000-7000-8000-000000000031',
          'vong-quay-san-sale-mau',
          1,
          'Thể lệ mẫu vòng quay bản thử',
          'Asia/Ho_Chi_Minh',
          2,
          NOT EXISTS (
            SELECT 1 FROM loyalty_reward_event_rules WHERE event_key = 'vong-quay-san-sale-mau' AND active
          )
        ),
        (
          '0195f000-0000-7000-8000-000000000032',
          'lac-hop-qua-cuoi-tuan-mau',
          1,
          'Thể lệ mẫu lắc hộp quà bản thử',
          'Asia/Ho_Chi_Minh',
          1,
          NOT EXISTS (
            SELECT 1 FROM loyalty_reward_event_rules WHERE event_key = 'lac-hop-qua-cuoi-tuan-mau' AND active
          )
        )
      ON CONFLICT (event_key, version) DO NOTHING;

      INSERT INTO loyalty_reward_event_outcomes (
        rule_id, outcome_key, sort_order, label, reward_points, weight
      )
      VALUES
        ('0195f000-0000-7000-8000-000000000031', 'bonus_15', 1, 'Thưởng 15 điểm khả dụng', 15, 4),
        ('0195f000-0000-7000-8000-000000000031', 'bonus_30', 2, 'Giải may mắn 30 điểm khả dụng', 30, 2),
        ('0195f000-0000-7000-8000-000000000031', 'good_luck', 3, 'Chúc may mắn lần sau', 0, 2),
        ('0195f000-0000-7000-8000-000000000032', 'gift_20', 1, 'Hộp quà 20 điểm khả dụng', 20, 3),
        ('0195f000-0000-7000-8000-000000000032', 'good_luck', 2, 'Chúc may mắn lần sau', 0, 1)
      ON CONFLICT (rule_id, outcome_key) DO NOTHING;

      INSERT INTO notification_dispatch_configs (
        id, version, dispatch_enabled, delivery_policy, allowed_category_ids, title_prefix, active
      )
      VALUES (
        '0195f000-0000-7000-8000-000000000034',
        1,
        true,
        'respect_member_level',
        ARRAY['home', 'tech', 'beauty', 'fashion'],
        '',
        NOT EXISTS (
          SELECT 1 FROM notification_dispatch_configs WHERE active
        )
      )
      ON CONFLICT (version) DO NOTHING;

      WITH demo_c AS (
        SELECT a.id
        FROM accounts a
        WHERE a.auth_provider = 'mock'
          AND a.auth_subject = 'demo-c'
          AND NOT EXISTS (
            SELECT 1 FROM deal_notification_preferences p WHERE p.account_id = a.id
          )
      ), inserted_pref AS (
        INSERT INTO deal_notification_preferences (account_id, enabled, level)
        SELECT id, true, 'all' FROM demo_c
        ON CONFLICT (account_id) DO NOTHING
        RETURNING account_id
      )
      INSERT INTO category_follows (account_id, category_id)
      SELECT inserted_pref.account_id, cat.id
      FROM inserted_pref
      CROSS JOIN (VALUES ('home'), ('tech')) AS cat(id)
      ON CONFLICT (account_id, category_id) DO NOTHING;
    `);
    await seedReconciliationFixtures(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

seedHome().then(
  () => console.log('Home demo data seeded.'),
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
