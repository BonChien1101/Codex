import { Injectable } from '@nestjs/common';

export interface AssistantNavigationAction {
  id: string;
  label: string;
  description: string;
  route: string;
}

export interface AssistantGuide {
  id: string;
  sortOrder: number;
  title: string;
  category: string;
  summary: string;
  keywords: readonly string[];
  steps: readonly string[];
  notes: readonly string[];
  primaryAction: AssistantNavigationAction;
  secondaryAction: AssistantNavigationAction;
}

export interface AssistantPresetQuestion {
  id: string;
  categoryLabel: string;
  question: string;
  description: string;
}

export interface AssistantCatalogOffer {
  id: string;
  kind: 'deal' | 'voucher';
  title: string;
  description: string;
  marketplaceId: string;
  marketplaceName: string;
  categoryId: string;
  categoryName: string;
  priceVnd: number | null;
  voucherCode: string | null;
  terms: string | null;
  expired: boolean;
  sortOrder?: number;
}

export interface AssistantCatalogSnapshot {
  offers: readonly AssistantCatalogOffer[];
}

export interface AssistantSource {
  id: string;
  kind: 'guide' | 'offer';
  title: string;
  subtitle: string;
  snippet: string;
  route: string;
  expired?: boolean;
}

export interface AssistantDealCard {
  id: string;
  kind: 'deal' | 'voucher';
  title: string;
  description: string;
  marketplaceId: string;
  marketplaceName: string;
  categoryId: string;
  categoryName: string;
  priceVnd: number | null;
  voucherCode: string | null;
  valueLabel: string;
  termsSummary: string;
  hasTerms: boolean;
  expired: boolean;
  route: string;
}

export type AssistantIntent =
  | 'deal_lookup'
  | 'usage_guide'
  | 'action_proposal'
  | 'fallback_help';
export type AssistantStatus = 'answered' | 'action_proposed' | 'insufficient_data';
export type AssistantMissingDataReason =
  | 'none'
  | 'no_matching_offers'
  | 'only_expired_offers'
  | 'empty_catalog'
  | 'unsupported_policy'
  | 'no_matching_knowledge';

export interface AssistantActionProposalDraft {
  kind: 'schedule_sale_reminder';
  offerId: string;
  offerTitle: string;
  marketplaceId: string;
  marketplaceName: string;
  priceVnd: number | null;
  valueLabel: string;
  triggerAt: string;
  timeZone: string;
  triggerLabel: string;
  reasonLabel: string;
}

export interface AssistantAnswerOptions {
  referenceNow?: Date;
  timeZone?: string;
}

export interface AssistantProviderInfo {
  name: 'MockAiProvider';
  model: 'noti-mock-qa-v1';
  deterministic: true;
  requiresAccount: false;
  requiresApiKey: false;
}

export interface AssistantResponse {
  question: string;
  normalizedQuestion: string;
  intent: AssistantIntent;
  status: AssistantStatus;
  missingDataReason: AssistantMissingDataReason;
  answer: string;
  sources: AssistantSource[];
  deals: AssistantDealCard[];
  suggestedActions: AssistantNavigationAction[];
  proposalDraft?: AssistantActionProposalDraft | null;
  provider: AssistantProviderInfo;
}

export const MOCK_AI_PROVIDER_INFO: AssistantProviderInfo = {
  name: 'MockAiProvider',
  model: 'noti-mock-qa-v1',
  deterministic: true,
  requiresAccount: false,
  requiresApiKey: false,
};

export const ASSISTANT_ACTIONS = {
  deals: {
    id: 'open-deals',
    label: 'Mở Deal Feed',
    description: 'Tìm và lọc deal, mã voucher theo sàn hoặc danh mục.',
    route: '/deals',
  },
  saleClock: {
    id: 'open-sale-clock',
    label: 'Mở Đồng hồ săn sale',
    description: 'Xem mốc giờ tham chiếu và đặt lịch nhắc săn sale.',
    route: '/sale-clock',
  },
  purchase: {
    id: 'open-purchase',
    label: 'Mở Dán link tích điểm',
    description: 'Dán link sản phẩm từ sàn để xem trước và tạo lượt mua ghi nhận.',
    route: '/purchase',
  },
  wallet: {
    id: 'open-wallet',
    label: 'Mở Ví điểm',
    description: 'Xem điểm chờ duyệt, điểm khả dụng và lịch sử đối soát đơn.',
    route: '/points-wallet',
  },
  rewards: {
    id: 'open-rewards',
    label: 'Mở Cửa hàng đổi quà',
    description: 'Đổi điểm khả dụng lấy voucher, thẻ điện thoại hoặc quà vật lý.',
    route: '/rewards',
  },
  myGifts: {
    id: 'open-my-gifts',
    label: 'Mở Quà của tôi',
    description: 'Xem mã quà đã cấp, điểm chốt và trạng thái đơn đổi quà.',
    route: '/my-gifts',
  },
  complaints: {
    id: 'open-complaints',
    label: 'Mở Khiếu nại đơn',
    description: 'Gửi hồ sơ tra soát đơn hoặc quà kèm minh chứng ảnh/video.',
    route: '/order-complaints',
  },
  checkIn: {
    id: 'open-checkin',
    label: 'Mở Điểm danh & hạng',
    description: 'Điểm danh tuần theo múi giờ chiến dịch và xem quyền lợi hạng.',
    route: '/loyalty/check-in',
  },
  dailyMissions: {
    id: 'open-daily-missions',
    label: 'Mở Nhiệm vụ hằng ngày',
    description: 'Tham gia nhiệm vụ xem deal hoặc đơn mua đủ chuẩn trong ngày.',
    route: '/loyalty/daily-missions',
  },
  communityMissions: {
    id: 'open-community-missions',
    label: 'Mở Nhiệm vụ cộng đồng',
    description: 'Nhận nhiệm vụ xác minh ưu đãi và gửi minh chứng ảnh/video.',
    route: '/loyalty/community-missions',
  },
  referrals: {
    id: 'open-referrals',
    label: 'Mở Giới thiệu bạn bè',
    description: 'Tạo hoặc nhập mã giới thiệu và theo dõi tiến độ thưởng.',
    route: '/loyalty/referrals',
  },
  dealShares: {
    id: 'open-deal-shares',
    label: 'Mở Chia sẻ deal & Bảng vàng',
    description: 'Tạo liên kết chia sẻ deal có thưởng và xem thứ hạng Bảng vàng.',
    route: '/loyalty/deal-shares',
  },
  rewardEvents: {
    id: 'open-reward-events',
    label: 'Mở Sự kiện có thưởng',
    description: 'Xem lịch mở và chơi thử mini-game theo thể lệ mẫu được duyệt.',
    route: '/loyalty/reward-events',
  },
  priceComparison: {
    id: 'open-price-comparison',
    label: 'Mở So sánh giá',
    description: 'Đối chiếu giá siêu thị và giá giao dịch trên sàn theo cùng quy cách.',
    route: '/price-comparison',
  },
  notificationSettings: {
    id: 'open-notification-settings',
    label: 'Mở Cài đặt thông báo',
    description: 'Bật thông báo Deal Feed và chọn danh mục ưu đãi theo dõi.',
    route: '/notifications/settings',
  },
  notificationInbox: {
    id: 'open-notifications',
    label: 'Mở Hộp thông báo',
    description: 'Đọc thông báo ưu đãi đã nhận trên tài khoản.',
    route: '/notifications',
  },
  community: {
    id: 'open-community',
    label: 'Mở Cộng đồng',
    description: 'Xem bài chia sẻ kinh nghiệm săn sale và bình luận cộng đồng.',
    route: '/community',
  },
} as const satisfies Record<string, AssistantNavigationAction>;

export const ASSISTANT_GUIDES: readonly AssistantGuide[] = [
  {
    id: 'find-deals',
    sortOrder: 1,
    title: 'Tìm deal, mã giảm giá và bật thông báo săn sale',
    category: 'Ưu đãi & Thông báo',
    summary:
      'Duyệt Trang chủ hoặc Deal Feed theo sàn và danh mục, sao chép mã voucher còn hạn, đặt lịch Đồng hồ săn sale và theo dõi danh mục quan tâm.',
    keywords: [
      'tim deal',
      'deal feed',
      'loc deal',
      'sao chep ma',
      'thong bao',
      'theo doi danh muc',
      'hen gio',
      'dong ho san sale',
      'nhac gio',
      'canh sale',
    ],
    steps: [
      'Mở Trang chủ hoặc Deal Feed để lọc ưu đãi theo sàn (Shopee, Lazada, TikTok Shop) và danh mục (Nhà cửa, Công nghệ, Làm đẹp, Thời trang).',
      'Chạm vào thẻ ưu đãi để xem giá, mã voucher, điều kiện áp dụng và thời hạn hiệu lực trước khi bấm Mua tích điểm.',
      'Mở Đồng hồ săn sale để xem giờ tham chiếu và đặt lịch nhắc cho các khung giờ mở sale.',
      'Sau khi đăng nhập, mở Hộp thông báo → Cài đặt thông báo để bật theo dõi các danh mục muốn nhận tin.',
    ],
    notes: [
      'Ưu đãi đã hết hạn vẫn hiển thị rõ nhãn Đã hết hạn để tránh áp mã vô ích.',
      'Khách chưa đăng nhập vẫn xem được toàn bộ danh mục ưu đãi công khai và Đồng hồ săn sale.',
    ],
    primaryAction: ASSISTANT_ACTIONS.deals,
    secondaryAction: ASSISTANT_ACTIONS.saleClock,
  },
  {
    id: 'earn-points',
    sortOrder: 2,
    title: 'Dán link sàn và mua hàng tích điểm',
    category: 'Mua hàng & Tích điểm',
    summary:
      'Dán liên kết Shopee, Lazada hoặc TikTok Shop hợp lệ để xem trước điều kiện, xác nhận mở sàn tạo lượt nhấp và nhận điểm khả dụng sau khi sàn đối soát duyệt.',
    keywords: [
      'dan link',
      'tich diem',
      'mua hang',
      'luot nhap',
      'cho duyet',
      'duyet diem',
      'doi soat',
      'ghi nhan don',
      'vi diem',
      'tao link',
    ],
    steps: [
      'Sao chép liên kết sản phẩm từ Shopee, Lazada hoặc TikTok Shop (hoặc chọn nút Mua tích điểm từ trang Chi tiết ưu đãi).',
      'Mở màn Dán link, dán URL sản phẩm rồi bấm Xem trước để kiểm tra sàn hỗ trợ và điều kiện ghi nhận.',
      'Đăng nhập tài khoản thành viên và bấm Xác nhận mở sàn để hệ thống tạo lượt nhấp có mã ghi nhận trước khi đặt đơn trên sàn.',
      'Theo dõi dòng đơn ở trạng thái Chờ duyệt trong Ví điểm; khi sàn gửi kết quả đối soát hợp lệ, điểm sẽ chuyển sang Điểm khả dụng.',
    ],
    notes: [
      'Việc đặt hàng và thanh toán luôn thực hiện trực tiếp trên ứng dụng hoặc website của sàn.',
      'Nếu đơn hoàn hàng hoặc hủy từng dòng, hệ thống chỉ điều chỉnh bút toán bù trừ cho đúng dòng đơn đó.',
    ],
    primaryAction: ASSISTANT_ACTIONS.purchase,
    secondaryAction: ASSISTANT_ACTIONS.wallet,
  },
  {
    id: 'redeem-rewards',
    sortOrder: 3,
    title: 'Đổi điểm khả dụng lấy voucher và quà',
    category: 'Ví điểm & Đổi quà',
    summary:
      'Dùng điểm khả dụng đã được đối soát duyệt để đổi voucher thương hiệu, thẻ điện thoại hoặc quà vật lý trong Cửa hàng đổi quà; điểm không quy đổi hay rút thành tiền mặt.',
    keywords: [
      'doi qua',
      'doi diem',
      'doi voucher',
      'the dien thoai',
      'qua vat ly',
      'ton kho',
      'qua cua toi',
      'diem kha dung',
      'cua hang qua',
    ],
    steps: [
      'Kiểm tra số dư Điểm khả dụng trong Ví điểm (Điểm chờ duyệt chưa dùng để đổi quà cho tới khi đối soát hoàn tất).',
      'Mở Cửa hàng đổi quà, xem mức điểm cần đổi, số suất Tồn có thể đổi, hạn dùng và điều kiện của từng phần quà.',
      'Bấm xác nhận đổi để hệ thống giữ điểm cùng suất quà với khóa yêu cầu chống bấm trùng.',
      'Mở Quà của tôi để sao chép mã voucher/thẻ nạp khi đơn được cấp thành công; nếu nhà cung cấp báo thất bại cuối, điểm và suất quà được hoàn tự động.',
    ],
    notes: [
      'Mỗi Đơn đổi quà khóa cố định Điểm chốt và Điều kiện chốt tại thời điểm xác nhận.',
      'Noti chỉ hỗ trợ đổi điểm lấy quà trong danh mục, không hỗ trợ chuyển hoặc rút điểm về tài khoản ngân hàng.',
    ],
    primaryAction: ASSISTANT_ACTIONS.rewards,
    secondaryAction: ASSISTANT_ACTIONS.myGifts,
  },
  {
    id: 'order-complaints',
    sortOrder: 4,
    title: 'Tra soát đơn thiếu điểm và gửi khiếu nại',
    category: 'Đối soát & Hỗ trợ',
    summary:
      'Gửi Hồ sơ khiếu nại kèm tệp minh chứng ảnh/video riêng tư khi đơn mua chưa khớp lượt nhấp, thiếu điểm hoặc quà đã đổi phát sinh sự cố.',
    keywords: [
      'khieu nai',
      'thieu diem',
      'chua ghi nhan',
      'chua khop',
      'tra soat',
      'minh chung',
      'ho so',
      'ho tro',
      'bo sung bang chung',
    ],
    steps: [
      'Kiểm tra khung ngày mở khiếu nại tính từ ngày đặt đơn theo giờ Việt Nam: Shopee từ ngày thứ 2–30, Lazada từ ngày thứ 3–45, TikTok Shop từ ngày thứ 1–14.',
      'Mở Ví điểm → Khiếu nại (hoặc Khiếu nại quà này trong Quà của tôi), nhập mã đơn/chọn sàn và đính kèm minh chứng JPG, PNG hoặc MP4 tối đa 5 MiB.',
      'Theo dõi mã hồ sơ KN-… và bổ sung minh chứng nếu Nhân sự hỗ trợ chuyển trạng thái Cần bổ sung minh chứng.',
      'Khi hồ sơ được kết luận chấp nhận, Ví điểm tự động ghi đúng một bút toán điều chỉnh cộng điểm khả dụng tương ứng.',
    ],
    notes: [
      'Tệp minh chứng được lưu riêng tư; chỉ chủ hồ sơ và Nhân sự hỗ trợ có thẩm quyền mới được xem.',
    ],
    primaryAction: ASSISTANT_ACTIONS.complaints,
    secondaryAction: ASSISTANT_ACTIONS.wallet,
  },
  {
    id: 'missions-and-checkin',
    sortOrder: 5,
    title: 'Điểm danh tuần, hạng thành viên, nhiệm vụ và sự kiện',
    category: 'Nhiệm vụ & Chiến dịch',
    summary:
      'Tích thêm điểm khả dụng qua Điểm danh tuần, Hạng thành viên, Nhiệm vụ hằng ngày, Nhiệm vụ cộng đồng, Giới thiệu bạn bè, Chia sẻ deal & Bảng vàng và Sự kiện có thưởng.',
    keywords: [
      'diem danh',
      'hang thanh vien',
      'nhiem vu',
      'nhiem vu hang ngay',
      'nhiem vu cong dong',
      'gioi thieu ban be',
      'ma gioi thieu',
      'chia se deal',
      'bang vang',
      'su kien co thuong',
      'vong quay',
      'lac hop qua',
      'tui than tai',
      'mini game',
    ],
    steps: [
      'Mở Điểm danh & hạng để nhận điểm mỗi ngày theo chu kỳ Thứ Hai – Chủ Nhật (cộng thêm điểm thưởng theo hạng Đồng, Bạc, Vàng).',
      'Mở Nhiệm vụ hằng ngày để tham gia nhiệm vụ xem deal còn hạn hoặc có đơn đối soát duyệt đạt ngưỡng trong ngày chiến dịch.',
      'Mở Nhiệm vụ cộng đồng, Giới thiệu bạn bè hoặc Chia sẻ deal & Bảng vàng để nhận thưởng khi hoàn thành đúng điều kiện thể lệ đã khóa.',
      'Mở Sự kiện có thưởng để chơi thử Vòng quay theo Thể lệ mẫu được duyệt (riêng Túi Thần Tài đang giữ trạng thái chờ đối chiếu cơ chế).',
    ],
    notes: [
      'Mọi lượt tham gia đã bắt đầu đều giữ nguyên phiên bản thể lệ đã khóa tại thời điểm ghi nhận.',
    ],
    primaryAction: ASSISTANT_ACTIONS.checkIn,
    secondaryAction: ASSISTANT_ACTIONS.dailyMissions,
  },
  {
    id: 'price-comparison',
    sortOrder: 6,
    title: 'So sánh giá siêu thị và giá lịch sử trên sàn',
    category: 'Khám phá & So sánh giá',
    summary:
      'Tìm mặt hàng có dấu hoặc không dấu và chọn đúng quy cách để đối chiếu giá thấp nhất, giá phổ biến trong 30 ngày giữa siêu thị và sàn thương mại điện tử.',
    keywords: [
      'so sanh gia',
      'gia sieu thi',
      'gia lich su',
      'gia thap nhat',
      'gia pho bien',
      'quy cach',
      'du lieu cu',
      'sua tuoi',
      'gao st25',
    ],
    steps: [
      'Từ Trang chủ, bấm So sánh giá và nhập tên mặt hàng cần tra cứu (hỗ trợ cả tiếng Việt có dấu và không dấu).',
      'Chọn đúng quy cách đóng gói (ví dụ 1 hộp × 180 ml, 4 hộp × 180 ml, 1 túi × 5 kg) để chỉ so sánh các mẫu đồng quy cách.',
      'Đọc mức Giá thấp nhất, Giá phổ biến và số mẫu quan sát hợp lệ trong cửa sổ 30 ngày gần nhất theo ngày Việt Nam.',
      'Lưu ý các dòng gắn nhãn Dữ liệu cũ (ngoài 30 ngày) hoặc Chưa ghi nhận giá sẽ được hiển thị minh bạch tại nguồn nhưng không tính vào thống kê.',
    ],
    notes: [
      'Công cụ So sánh giá mở công khai ngay từ Trang chủ mà không yêu cầu đăng nhập tài khoản.',
    ],
    primaryAction: ASSISTANT_ACTIONS.priceComparison,
    secondaryAction: ASSISTANT_ACTIONS.deals,
  },
];

export const ASSISTANT_PRESET_QUESTIONS: readonly AssistantPresetQuestion[] = [
  {
    id: 'preset-active-deal',
    categoryLabel: 'Hỏi deal còn hạn',
    question: 'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
    description: 'Tra cứu ưu đãi và mã voucher Shopee đang mở kèm thẻ deal mở được.',
  },
  {
    id: 'preset-lazada-tech',
    categoryLabel: 'Deal theo sàn',
    question: 'Tìm ưu đãi tai nghe hoặc voucher phụ kiện trên Lazada',
    description: 'Lọc ưu đãi ngành Công nghệ trên Lazada và mở trực tiếp trang chi tiết.',
  },
  {
    id: 'preset-how-to-earn',
    categoryLabel: 'Cách tích điểm',
    question: 'Làm sao dán link mua hàng tích điểm và khi nào điểm được duyệt?',
    description: 'Trả lời từ bài hướng dẫn chính thức và dẫn tới màn Dán link / Ví điểm.',
  },
  {
    id: 'preset-how-to-redeem',
    categoryLabel: 'Cách đổi quà',
    question: 'Cách đổi điểm khả dụng lấy voucher và kiểm tra quà đã đổi?',
    description: 'Giải thích quy trình giữ điểm, tồn có thể đổi và dẫn tới Cửa hàng đổi quà.',
  },
  {
    id: 'preset-expired-deal',
    categoryLabel: 'Deal đã hết hạn',
    question: 'Deal túi tote canvas hiện còn hạn áp dụng không?',
    description: 'Kiểm chứng trường hợp chỉ có ưu đãi đã hết hạn trong dữ liệu.',
  },
  {
    id: 'preset-missing-data',
    categoryLabel: 'Thiếu dữ liệu / Ngoài phạm vi',
    question: 'Có deal tủ lạnh Side by Side Inverter nào còn hạn không?',
    description: 'Kiểm chứng phản hồi xác định, không bịa dữ liệu khi chưa có deal khớp.',
  },
];

export const ASSISTANT_ACTION_PRESETS: readonly AssistantPresetQuestion[] = [
  {
    id: 'action-preset-thermos-noon',
    categoryLabel: 'Đề xuất nhắc khung 12:00',
    question: 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
    description: 'Xem trước đề xuất nhắc khung sale 12:00 và chỉ lưu khi xác nhận.',
  },
  {
    id: 'action-preset-earbuds-evening',
    categoryLabel: 'Đề xuất nhắc khung 20:00',
    question: 'Đặt lịch nhắc giờ sale Tai nghe Bluetooth lúc 20:00',
    description: 'Xem trước đề xuất đặt lịch nhắc giờ sale buổi tối trên Lazada.',
  },
  {
    id: 'action-preset-thermos-30s',
    categoryLabel: 'Đề xuất nhắc sau 30 giây',
    question: 'Nhắc giờ sale Bình giữ nhiệt sau 30 giây',
    description: 'Xem trước đề xuất nhắc nhanh sau 30 giây để đối chiếu với Đồng hồ săn sale.',
  },
];

const REMINDER_ACTION_PHRASES = [
  'nhac toi',
  'nhac minh',
  'nhac giup',
  'nhac dum',
  'nhac ho',
  'nhac gio sale',
  'nhac gio san sale',
  'nhac san sale',
  'nhac khung sale',
  'dat lich nhac',
  'tao lich nhac',
  'len lich nhac',
  'them lich nhac',
  'luu lich nhac',
  'dat nhac',
  'hen gio sale',
  'hen gio san sale',
  'hen gio nhac',
  'dat hen gio',
] as const;

const REMINDER_ACTION_STOPWORDS = new Set([
  'nhac',
  'dat',
  'lich',
  'hen',
  'gio',
  'luc',
  'vao',
  'sau',
  'giay',
  'sec',
  'phut',
  'min',
  'tieng',
  'hom',
  'nay',
  'ngay',
  'mai',
  'khung',
  'tao',
  'len',
  'them',
  'luu',
  'giup',
  'dum',
  'ho',
  'san',
  'sale',
  'sang',
  'trua',
  'chieu',
  'toi',
  'dem',
]);

const UNSUPPORTED_POLICY_PHRASES = [
  'rut diem',
  'rut tien',
  'chuyen diem thanh tien',
  'doi thanh tien',
  'tien mat',
  'tai khoan ngan hang',
  'chuyen khoan ngan hang',
  'dat don ho',
  'dat hang ho',
  'thanh toan ho',
] as const;

const USAGE_PHRASES = [
  'lam sao',
  'lam the nao',
  'nhu the nao',
  'cach ',
  'huong dan',
  'quy trinh',
  'khi nao',
  'bao lau',
  'tich diem',
  'dan link',
  'doi diem',
  'doi qua',
  'khieu nai',
  'thieu diem',
  'chua ghi nhan',
  'diem danh',
  'hang thanh vien',
  'nhiem vu',
  'gioi thieu ban be',
  'ma gioi thieu',
  'chia se deal',
  'bang vang',
  'vong quay',
  'lac hop qua',
  'tui than tai',
  'su kien co thuong',
  'mini game',
  'so sanh gia',
  'hen gio',
  'dong ho san sale',
  'cai dat thong bao',
  'bat thong bao',
] as const;

const DEAL_SIGNAL_WORDS = new Set([
  'deal',
  'voucher',
  'uu',
  'dai',
  'ma',
  'giam',
  'khuyen',
  'mai',
  'sale',
  'shopee',
  'lazada',
  'tiktok',
]);

const GENERIC_DEAL_QUERY_STOPWORDS = new Set([
  'co',
  'deal',
  'deals',
  'uu',
  'dai',
  'voucher',
  'ma',
  'giam',
  'gia',
  'khuyen',
  'mai',
  'nao',
  'con',
  'han',
  'het',
  'khong',
  'hien',
  'tai',
  'ap',
  'dung',
  'duoc',
  'tim',
  'kiem',
  'cho',
  'toi',
  'minh',
  'xem',
  'hoi',
  've',
  'tren',
  'o',
  'san',
  'cua',
  'va',
  'hoac',
  'hay',
  'la',
  'gi',
  'mua',
  'hang',
  're',
  'tot',
  'moi',
  'nhat',
  'danh',
  'muc',
  'nganh',
  'shopee',
  'lazada',
  'tiktok',
  'shop',
  'nha',
  'cong',
  'nghe',
  'lam',
  'dep',
  'thoi',
  'trang',
]);

const MARKETPLACE_ALIASES: ReadonlyArray<{ id: string; label: string; patterns: readonly string[] }> = [
  { id: 'shopee', label: 'Shopee', patterns: ['shopee'] },
  { id: 'lazada', label: 'Lazada', patterns: ['lazada'] },
  { id: 'tiktok-shop', label: 'TikTok Shop', patterns: ['tiktok shop', 'tiktok'] },
];

const CATEGORY_ALIASES: ReadonlyArray<{ id: string; label: string; patterns: readonly string[] }> = [
  { id: 'home', label: 'Nhà cửa', patterns: ['nha cua', 'gia dung'] },
  { id: 'tech', label: 'Công nghệ', patterns: ['cong nghe'] },
  { id: 'beauty', label: 'Làm đẹp', patterns: ['lam dep', 'my pham'] },
  { id: 'fashion', label: 'Thời trang', patterns: ['thoi trang'] },
];

export function foldVietnamese(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function formatVndDeterministic(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const digits = Math.abs(Math.trunc(amount)).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${grouped} ₫`;
}

function toDealCard(offer: AssistantCatalogOffer): AssistantDealCard {
  const valueLabel =
    offer.priceVnd !== null
      ? formatVndDeterministic(offer.priceVnd)
      : offer.voucherCode && offer.voucherCode.trim().length > 0
        ? `Mã ${offer.voucherCode.trim()}`
        : 'Chưa ghi nhận mức giá hoặc mã';
  const trimmedTerms = offer.terms?.trim() ?? '';
  const hasTerms = trimmedTerms.length > 0;
  return {
    id: offer.id,
    kind: offer.kind,
    title: offer.title,
    description: offer.description,
    marketplaceId: offer.marketplaceId,
    marketplaceName: offer.marketplaceName,
    categoryId: offer.categoryId,
    categoryName: offer.categoryName,
    priceVnd: offer.priceVnd,
    voucherCode: offer.voucherCode,
    valueLabel,
    termsSummary: hasTerms
      ? trimmedTerms
      : 'Chưa có điều kiện chi tiết trên dữ liệu ưu đãi.',
    hasTerms,
    expired: offer.expired,
    route: `/offers/${encodeURIComponent(offer.id)}`,
  };
}

function guideToSource(guide: AssistantGuide): AssistantSource {
  return {
    id: guide.id,
    kind: 'guide',
    title: guide.title,
    subtitle: `Bài hướng dẫn · ${guide.category}`,
    snippet: guide.summary,
    route: `/assistant/guides/${encodeURIComponent(guide.id)}`,
  };
}

function offerToSource(card: AssistantDealCard): AssistantSource {
  return {
    id: card.id,
    kind: 'offer',
    title: card.title,
    subtitle: `${card.marketplaceName} · ${card.categoryName} · ${card.expired ? 'Đã hết hạn' : 'Còn hạn'}`,
    snippet: `${card.valueLabel} — ${card.description}`,
    route: card.route,
    expired: card.expired,
  };
}

function uniqueActions(actions: readonly AssistantNavigationAction[]): AssistantNavigationAction[] {
  const seen = new Set<string>();
  const result: AssistantNavigationAction[] = [];
  for (const action of actions) {
    if (!seen.has(action.route)) {
      seen.add(action.route);
      result.push(action);
    }
  }
  return result;
}

function uniqueSources(sources: readonly AssistantSource[]): AssistantSource[] {
  const seen = new Set<string>();
  const result: AssistantSource[] = [];
  for (const source of sources) {
    if (!seen.has(source.route)) {
      seen.add(source.route);
      result.push(source);
    }
  }
  return result;
}

const GUIDE_TOKEN_STOPWORDS = new Set([
  'co',
  'khong',
  'la',
  'va',
  'hoac',
  'hay',
  'cho',
  'cua',
  'trong',
  'tren',
  'voi',
  'khi',
  'neu',
  'thi',
  'ro',
  'noi',
  'dung',
  'ap',
  'the',
  'nao',
  'lam',
  'sao',
  'cach',
  've',
  'dau',
  'gi',
  'toi',
  'minh',
  'ban',
  'noti',
  'app',
  'ung',
]);

function scoreGuides(normalized: string, tokens: readonly string[]) {
  const padded = ` ${normalized} `;
  return ASSISTANT_GUIDES.map((guide) => {
    let score = 0;
    let keywordHits = 0;
    for (const kw of guide.keywords) {
      if (padded.includes(` ${kw} `)) {
        score += kw.includes(' ') ? 6 : 3;
        keywordHits += 1;
      }
    }
    const paddedTitle = ` ${foldVietnamese(guide.title)} `;
    const paddedSummary = ` ${foldVietnamese(guide.summary)} `;
    for (const token of tokens) {
      if (token.length < 3 || GUIDE_TOKEN_STOPWORDS.has(token)) continue;
      if (paddedTitle.includes(` ${token} `)) score += 2;
      else if (paddedSummary.includes(` ${token} `)) score += 1;
    }
    return { guide, score, keywordHits };
  })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.guide.sortOrder - b.guide.sortOrder);
}

function resolveUsageActions(
  normalized: string,
  primaryGuide: AssistantGuide,
  secondaryGuide?: AssistantGuide,
): AssistantNavigationAction[] {
  const specific: AssistantNavigationAction[] = [];
  if (normalized.includes('gioi thieu') || normalized.includes('ma gioi thieu')) {
    specific.push(ASSISTANT_ACTIONS.referrals);
  }
  if (normalized.includes('chia se deal') || normalized.includes('bang vang')) {
    specific.push(ASSISTANT_ACTIONS.dealShares);
  }
  if (normalized.includes('nhiem vu cong dong')) {
    specific.push(ASSISTANT_ACTIONS.communityMissions);
  }
  if (normalized.includes('nhiem vu hang ngay')) {
    specific.push(ASSISTANT_ACTIONS.dailyMissions);
  }
  if (
    normalized.includes('vong quay') ||
    normalized.includes('lac hop qua') ||
    normalized.includes('tui than tai') ||
    normalized.includes('su kien co thuong') ||
    normalized.includes('mini game')
  ) {
    specific.push(ASSISTANT_ACTIONS.rewardEvents);
  }
  if (normalized.includes('cai dat thong bao') || normalized.includes('theo doi danh muc')) {
    specific.push(ASSISTANT_ACTIONS.notificationSettings);
  } else if (normalized.includes('hop thong bao')) {
    specific.push(ASSISTANT_ACTIONS.notificationInbox);
  }
  if (normalized.includes('qua cua toi')) {
    specific.push(ASSISTANT_ACTIONS.myGifts);
  }
  if (normalized.includes('cong dong') && !normalized.includes('nhiem vu cong dong')) {
    specific.push(ASSISTANT_ACTIONS.community);
  }

  return uniqueActions([
    ...specific,
    primaryGuide.primaryAction,
    primaryGuide.secondaryAction,
    ...(secondaryGuide ? [secondaryGuide.primaryAction] : []),
  ]).slice(0, 3);
}

function zonedWallClockParts(utcDate: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(utcDate);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    hour: Number(read('hour')),
    minute: Number(read('minute')),
    second: Number(read('second')),
    yearStr: read('year'),
    monthStr: read('month'),
    dayStr: read('day'),
    hourStr: read('hour'),
    minuteStr: read('minute'),
    secondStr: read('second'),
  };
}

function wallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date {
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  const offsetAt = (ms: number) => {
    const p = zonedWallClockParts(new Date(ms), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  const firstOffset = offsetAt(guessUtc);
  const candidate = guessUtc - firstOffset;
  const secondOffset = offsetAt(candidate);
  return new Date(guessUtc - secondOffset);
}

function formatZonedTimestamp(utcDate: Date, timeZone: string): string {
  const p = zonedWallClockParts(utcDate, timeZone);
  return `${p.dayStr}/${p.monthStr}/${p.yearStr} · ${p.hourStr}:${p.minuteStr}:${p.secondStr} (${timeZone})`;
}

function resolveProposedReminderSchedule(
  rawQuestion: string,
  normalized: string,
  referenceNow: Date,
  timeZone: string,
): { triggerAt: Date; triggerLabel: string; reasonLabel: string } {
  const padded = ` ${normalized} `;
  const relativeMatch = normalized.match(
    /\bsau\s+(\d{1,4})\s*(giay|s|sec|phut|p|min|gio|tieng)\b/,
  );
  if (relativeMatch) {
    const rawAmount = Number(relativeMatch[1]);
    const unit = relativeMatch[2];
    if (unit === 'giay' || unit === 's' || unit === 'sec') {
      const seconds = Math.max(5, Math.min(86_400, rawAmount));
      const triggerAt = new Date(referenceNow.getTime() + seconds * 1000);
      return {
        triggerAt,
        triggerLabel: formatZonedTimestamp(triggerAt, timeZone),
        reasonLabel: `Sau ${seconds} giây kể từ thời điểm đề xuất`,
      };
    }
    if (unit === 'phut' || unit === 'p' || unit === 'min') {
      const minutes = Math.max(1, Math.min(10_080, rawAmount));
      const triggerAt = new Date(referenceNow.getTime() + minutes * 60_000);
      return {
        triggerAt,
        triggerLabel: formatZonedTimestamp(triggerAt, timeZone),
        reasonLabel: `Sau ${minutes} phút kể từ thời điểm đề xuất`,
      };
    }
    const hours = Math.max(1, Math.min(168, rawAmount));
    const triggerAt = new Date(referenceNow.getTime() + hours * 3_600_000);
    return {
      triggerAt,
      triggerLabel: formatZonedTimestamp(triggerAt, timeZone),
      reasonLabel: `Sau ${hours} giờ kể từ thời điểm đề xuất`,
    };
  }

  const foldedPunct = rawQuestion
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd')
    .trim();

  let hour = 12;
  let minute = 0;
  let second = 0;
  let explicitClock = false;

  const colonMatch = foldedPunct.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b/);
  const hMatch = !colonMatch
    ? foldedPunct.match(/\b([01]?\d|2[0-3])\s*h(?:\s*([0-5]\d))?\b/)
    : null;
  const gioMatch =
    !colonMatch && !hMatch
      ? normalized.match(/\b(?:luc|vao|khung)\s+([01]?\d|2[0-3])\s*gio(?:\s*([0-5]?\d))?\b/)
      : null;

  if (colonMatch) {
    hour = Number(colonMatch[1]);
    minute = Number(colonMatch[2]);
    second = colonMatch[3] ? Number(colonMatch[3]) : 0;
    explicitClock = true;
  } else if (hMatch) {
    hour = Number(hMatch[1]);
    minute = hMatch[2] ? Number(hMatch[2]) : 0;
    explicitClock = true;
  } else if (gioMatch) {
    hour = Number(gioMatch[1]);
    minute = gioMatch[2] ? Number(gioMatch[2]) : 0;
    explicitClock = true;
  }

  const nowParts = zonedWallClockParts(referenceNow, timeZone);
  const forceTomorrow = padded.includes(' ngay mai ');
  let dayOffset = forceTomorrow ? 1 : 0;
  let triggerAt = wallTimeToUtc(
    nowParts.year,
    nowParts.month,
    nowParts.day + dayOffset,
    hour,
    minute,
    second,
    timeZone,
  );
  if (!forceTomorrow && triggerAt.getTime() <= referenceNow.getTime()) {
    dayOffset = 1;
    triggerAt = wallTimeToUtc(
      nowParts.year,
      nowParts.month,
      nowParts.day + 1,
      hour,
      minute,
      second,
      timeZone,
    );
  }

  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const reasonLabel = explicitClock
    ? `Khung ${hh}:${mm}${dayOffset > 0 ? ' ngày kế tiếp' : ''} theo múi giờ ${timeZone}`
    : `Mốc sale mẫu ${hh}:${mm} theo múi giờ ${timeZone}`;

  return {
    triggerAt,
    triggerLabel: formatZonedTimestamp(triggerAt, timeZone),
    reasonLabel,
  };
}

@Injectable()
export class MockAiProvider {
  readonly info = MOCK_AI_PROVIDER_INFO;
  readonly guides = ASSISTANT_GUIDES;
  readonly presetQuestions = ASSISTANT_PRESET_QUESTIONS;
  readonly actionPresets = ASSISTANT_ACTION_PRESETS;

  getGuide(id: string): AssistantGuide | undefined {
    return this.guides.find((guide) => guide.id === id);
  }

  answer(
    question: string,
    catalog: AssistantCatalogSnapshot,
    options?: AssistantAnswerOptions,
  ): AssistantResponse {
    const trimmedQuestion = question.trim();
    const normalized = foldVietnamese(trimmedQuestion);
    const tokens = normalized ? normalized.split(/\s+/) : [];
    const padded = ` ${normalized} `;

    // 1. Out-of-scope / unsupported policy check (e.g. withdrawing points to cash/bank, placing orders on behalf of users)
    if (UNSUPPORTED_POLICY_PHRASES.some((phrase) => normalized.includes(phrase))) {
      const redeemGuide = this.getGuide('redeem-rewards')!;
      const earnGuide = this.getGuide('earn-points')!;
      return {
        question: trimmedQuestion,
        normalizedQuestion: normalized,
        intent: 'fallback_help',
        status: 'insufficient_data',
        missingDataReason: 'unsupported_policy',
        answer:
          'Noti chưa hỗ trợ rút/chuyển điểm thành tiền mặt về ngân hàng hoặc đặt đơn, thanh toán thay người dùng. ' +
          'Điểm khả dụng sau khi sàn đối soát chỉ dùng để đổi voucher, thẻ điện thoại hoặc quà vật lý trong Cửa hàng đổi quà.',
        sources: [guideToSource(redeemGuide), guideToSource(earnGuide)],
        deals: [],
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.rewards,
          ASSISTANT_ACTIONS.wallet,
          ASSISTANT_ACTIONS.deals,
        ]),
        provider: this.info,
      };
    }

    const hasUsagePhrase = USAGE_PHRASES.some((phrase) => padded.includes(` ${phrase.trim()} `) || normalized.startsWith(phrase));
    const guideScores = scoreGuides(normalized, tokens);

    const matchedMarketplaces = MARKETPLACE_ALIASES.filter(({ patterns }) =>
      patterns.some((pattern) => padded.includes(` ${pattern} `)),
    );
    const matchedCategories = CATEGORY_ALIASES.filter(({ patterns }) =>
      patterns.some((pattern) => padded.includes(` ${pattern} `)),
    );

    const wantsVoucher =
      padded.includes(' voucher ') ||
      normalized.includes('ma giam') ||
      normalized.includes('ma uu dai');
    const wantsDeal =
      padded.includes(' deal ') ||
      normalized.includes('uu dai') ||
      normalized.includes('khuyen mai') ||
      !wantsVoucher;

    const hasDealSignal =
      tokens.some((token) => DEAL_SIGNAL_WORDS.has(token)) ||
      matchedMarketplaces.length > 0 ||
      matchedCategories.length > 0;

    const isHowToQuestion =
      padded.includes(' lam sao ') ||
      padded.includes(' lam the nao ') ||
      padded.includes(' nhu the nao ') ||
      padded.includes(' huong dan ') ||
      padded.includes(' quy trinh ') ||
      normalized.startsWith('cach ') ||
      padded.includes(' hoi cach ') ||
      padded.includes(' cach dat ') ||
      padded.includes(' cach tao ') ||
      padded.includes(' cach hen ') ||
      padded.includes(' cach dung ') ||
      padded.includes(' cach huy ') ||
      padded.includes(' cach sua ');

    const isReminderActionIntent =
      !isHowToQuestion &&
      REMINDER_ACTION_PHRASES.some((phrase) => padded.includes(` ${phrase} `));

    // Extract product-specific tokens (also preserve "gia do" -> 'do' etc., while stripping generic query words)
    const specificTokens = tokens.filter((token) => {
      if (token.length < 2) return false;
      if (isReminderActionIntent) {
        if (REMINDER_ACTION_STOPWORDS.has(token)) return false;
        if (/^\d+(?:h\d*)?$/.test(token)) return false;
      }
      if (token === 'gia' && padded.includes(' gia do ')) return true;
      if (token === 'nha' && !padded.includes(' nha cua ')) return true;
      if (token === 'tai' && padded.includes(' tai nghe ')) return true;
      return !GENERIC_DEAL_QUERY_STOPWORDS.has(token);
    });

    // Check how strongly any catalog offer matches specific product tokens
    const sortedOffers = [...catalog.offers].sort(
      (a, b) =>
        Number(a.expired) - Number(b.expired) ||
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.id.localeCompare(b.id),
    );

    const filteredByFacet = sortedOffers.filter((offer) => {
      const marketOk =
        matchedMarketplaces.length === 0 ||
        matchedMarketplaces.some((m) => m.id === offer.marketplaceId);
      const categoryOk =
        matchedCategories.length === 0 ||
        matchedCategories.some((c) => c.id === offer.categoryId);
      return marketOk && categoryOk;
    });

    const scoredOffers = filteredByFacet
      .map((offer) => {
        const titleFolded = ` ${foldVietnamese(`${offer.title} ${offer.voucherCode ?? ''}`)} `;
        const descFolded = ` ${foldVietnamese(offer.description)} `;
        const rawLower = `${offer.title} ${offer.description}`.toLowerCase();
        const rawQuestionLower = trimmedQuestion.toLowerCase();
        let tokenHits = 0;
        let strongTitleHit = false;
        for (const token of specificTokens) {
          if (token === 'tu') {
            const matchesCabinet =
              rawQuestionLower.includes('tủ')
                ? rawLower.includes('tủ')
                : titleFolded.includes(' tu ');
            if (matchesCabinet) {
              tokenHits += 1;
            }
            continue;
          }
          const inTitle =
            titleFolded.includes(` ${token} `) ||
            (token.length >= 4 && titleFolded.includes(token));
          const inDesc =
            descFolded.includes(` ${token} `) ||
            (token.length >= 4 && descFolded.includes(token));
          if (inTitle || inDesc) {
            tokenHits += 1;
            if (inTitle && token.length >= 4) {
              strongTitleHit = true;
            }
          }
        }
        const meetsSpecificThreshold =
          specificTokens.length < 3 ? tokenHits >= 1 : tokenHits >= 2 || strongTitleHit;
        const effectiveTokenHits = meetsSpecificThreshold ? tokenHits : 0;
        const kindBonus =
          (wantsVoucher && offer.kind === 'voucher' ? 1 : 0) +
          (wantsDeal && offer.kind === 'deal' ? 1 : 0);
        return { offer, tokenHits: effectiveTokenHits, kindBonus };
      })
      .filter(({ offer, tokenHits }) => {
        if (specificTokens.length === 0) {
          if (wantsVoucher && !wantsDeal) return offer.kind === 'voucher';
          return true;
        }
        if (tokenHits > 0) return true;
        // If user asked for both a specific deal AND vouchers on a specific marketplace/category (e.g. "deal bình giữ nhiệt hoặc mã giảm giá Shopee")
        if (
          wantsVoucher &&
          offer.kind === 'voucher' &&
          (matchedMarketplaces.length > 0 || matchedCategories.length > 0)
        ) {
          return true;
        }
        return false;
      })
      .sort(
        (a, b) =>
          Number(a.offer.expired) - Number(b.offer.expired) ||
          b.tokenHits - a.tokenHits ||
          b.kindBonus - a.kindBonus ||
          (a.offer.sortOrder ?? 0) - (b.offer.sortOrder ?? 0) ||
          a.offer.id.localeCompare(b.offer.id),
      );

    const hasDirectProductOfferHit = scoredOffers.some(({ tokenHits }) => tokenHits > 0);

    if (isReminderActionIntent) {
      return this.buildReminderProposalResponse({
        question: trimmedQuestion,
        normalized,
        catalog,
        specificTokens,
        scoredOffers,
        hasDirectProductOfferHit,
        matchedMarketplaces,
        matchedCategories,
        referenceNow: options?.referenceNow ?? new Date(),
        timeZone: options?.timeZone ?? 'Asia/Ho_Chi_Minh',
      });
    }

    // 2. Decide between usage_guide and deal_lookup
    const isUsageIntent =
      hasUsagePhrase &&
      guideScores.length > 0 &&
      !(hasDirectProductOfferHit && !padded.includes(' lam sao ') && !padded.includes(' cach '));

    if (isUsageIntent) {
      return this.buildUsageResponse(trimmedQuestion, normalized, guideScores);
    }

    if (hasDealSignal || hasDirectProductOfferHit) {
      return this.buildDealResponse({
        question: trimmedQuestion,
        normalized,
        catalog,
        specificTokens,
        scoredOffers,
        hasDirectProductOfferHit,
        matchedMarketplaces,
        matchedCategories,
      });
    }

    if (guideScores.length > 0 && guideScores[0].keywordHits > 0 && guideScores[0].score >= 4) {
      return this.buildUsageResponse(trimmedQuestion, normalized, guideScores);
    }

    // 3. Fallback when question has no matching knowledge in guides or deals
    const findDealsGuide = this.getGuide('find-deals')!;
    const earnGuide = this.getGuide('earn-points')!;
    return {
      question: trimmedQuestion,
      normalizedQuestion: normalized,
      intent: 'fallback_help',
      status: 'insufficient_data',
      missingDataReason: 'no_matching_knowledge',
      answer:
        'Hiện chưa có dữ liệu xác thực hoặc bài hướng dẫn khớp trực tiếp với câu hỏi này trên kho dữ liệu local. ' +
        'Bạn có thể hỏi về ưu đãi theo sàn/ngành hàng, cách dán link tích điểm, đổi quà, so sánh giá hoặc mở Trung tâm trợ giúp bên dưới.',
      sources: [guideToSource(findDealsGuide), guideToSource(earnGuide)],
      deals: [],
      suggestedActions: uniqueActions([
        ASSISTANT_ACTIONS.deals,
        ASSISTANT_ACTIONS.purchase,
        ASSISTANT_ACTIONS.complaints,
      ]),
      provider: this.info,
    };
  }

  private buildUsageResponse(
    question: string,
    normalized: string,
    guideScores: ReadonlyArray<{ guide: AssistantGuide; score: number }>,
  ): AssistantResponse {
    const primary = guideScores[0].guide;
    const secondary =
      guideScores.length > 1 && guideScores[1].score >= Math.max(4, guideScores[0].score - 3)
        ? guideScores[1].guide
        : undefined;

    const highlightedSteps = primary.steps
      .slice(0, 3)
      .map((step, index) => `${index + 1}) ${step}`)
      .join(' ');
    const noteLine = primary.notes[0] ? ` Lưu ý: ${primary.notes[0]}` : '';

    return {
      question,
      normalizedQuestion: normalized,
      intent: 'usage_guide',
      status: 'answered',
      missingDataReason: 'none',
      answer: `${primary.summary} Các bước thực hiện: ${highlightedSteps}${noteLine}`,
      sources: uniqueSources([
        guideToSource(primary),
        ...(secondary ? [guideToSource(secondary)] : []),
      ]),
      deals: [],
      suggestedActions: resolveUsageActions(normalized, primary, secondary),
      provider: this.info,
    };
  }

  private buildDealResponse(params: {
    question: string;
    normalized: string;
    catalog: AssistantCatalogSnapshot;
    specificTokens: readonly string[];
    scoredOffers: ReadonlyArray<{ offer: AssistantCatalogOffer; tokenHits: number }>;
    hasDirectProductOfferHit: boolean;
    matchedMarketplaces: ReadonlyArray<{ id: string; label: string }>;
    matchedCategories: ReadonlyArray<{ id: string; label: string }>;
  }): AssistantResponse {
    const {
      question,
      normalized,
      catalog,
      specificTokens,
      scoredOffers,
      hasDirectProductOfferHit,
      matchedMarketplaces,
      matchedCategories,
    } = params;
    const findDealsGuide = this.getGuide('find-deals')!;
    const priceGuide = this.getGuide('price-comparison')!;

    if (catalog.offers.length === 0) {
      return {
        question,
        normalizedQuestion: normalized,
        intent: 'deal_lookup',
        status: 'insufficient_data',
        missingDataReason: 'empty_catalog',
        answer:
          'Danh mục ưu đãi hiện chưa có dữ liệu deal hoặc mã giảm giá nào để đối chiếu. ' +
          'Hệ thống không suy đoán mức giá hay mã voucher; bạn có thể mở Deal Feed để tải lại hoặc đặt lịch ở Đồng hồ săn sale.',
        sources: [guideToSource(findDealsGuide)],
        deals: [],
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.deals,
          ASSISTANT_ACTIONS.saleClock,
        ]),
        provider: this.info,
      };
    }

    // If the user asked for a specific product noun (e.g. "tủ lạnh") and zero offers matched that noun, do not return unrelated vouchers
    const effectiveMatches =
      specificTokens.length > 0 && !hasDirectProductOfferHit
        ? []
        : scoredOffers.map(({ offer }) => offer);

    if (effectiveMatches.length === 0) {
      const scopeParts = [
        ...matchedMarketplaces.map((m) => m.label),
        ...matchedCategories.map((c) => c.label),
      ];
      const scopeSuffix = scopeParts.length > 0 ? ` trong phạm vi ${scopeParts.join(' · ')}` : '';
      return {
        question,
        normalizedQuestion: normalized,
        intent: 'deal_lookup',
        status: 'insufficient_data',
        missingDataReason: 'no_matching_offers',
        answer:
          `Hiện chưa có dữ liệu ưu đãi hoặc mã giảm giá khớp với yêu cầu của bạn${scopeSuffix}. ` +
          'Trợ lý không tạo giá hoặc mã giả định; bạn có thể mở Deal Feed để duyệt toàn bộ ưu đãi đang mở hoặc kiểm tra So sánh giá.',
        sources: [guideToSource(findDealsGuide), guideToSource(priceGuide)],
        deals: [],
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.deals,
          ASSISTANT_ACTIONS.priceComparison,
          ASSISTANT_ACTIONS.saleClock,
        ]),
        provider: this.info,
      };
    }

    const activeOffers = effectiveMatches.filter((offer) => !offer.expired);
    const expiredOffers = effectiveMatches.filter((offer) => offer.expired);

    if (activeOffers.length === 0) {
      const cards = expiredOffers.slice(0, 3).map(toDealCard);
      const summaryList = cards
        .map((card) => `${card.title} (${card.marketplaceName}, ${card.valueLabel} — Đã hết hạn)`)
        .join('; ');
      return {
        question,
        normalizedQuestion: normalized,
        intent: 'deal_lookup',
        status: 'insufficient_data',
        missingDataReason: 'only_expired_offers',
        answer:
          `Hiện không còn ưu đãi còn hạn khớp yêu cầu; dữ liệu chỉ ghi nhận mục đã kết thúc: ${summaryList}. ` +
          'Bạn có thể mở thẻ bên dưới để đối chiếu thông tin cũ hoặc sang Deal Feed tìm ưu đãi đang mở.',
        sources: uniqueSources([
          ...cards.map(offerToSource),
          guideToSource(findDealsGuide),
        ]),
        deals: cards,
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.deals,
          ASSISTANT_ACTIONS.saleClock,
        ]),
        provider: this.info,
      };
    }

    const cards = activeOffers.slice(0, 4).map(toDealCard);
    const summaryList = cards
      .map((card) => `${card.title} trên ${card.marketplaceName} (${card.valueLabel})`)
      .join('; ');
    const missingDetailNote = cards.some(
      (card) => !card.hasTerms || (card.priceVnd === null && !card.voucherCode),
    )
      ? ' Một số thẻ chưa ghi nhận đủ mức giá hoặc điều kiện chi tiết nên được giữ nguyên trạng thái thiếu dữ liệu trên thẻ.'
      : '';
    const firstDealAction: AssistantNavigationAction = {
      id: `open-offer-${cards[0].id}`,
      label: `Xem ưu đãi: ${cards[0].title}`,
      description: `Mở trang chi tiết ${cards[0].title} (${cards[0].marketplaceName}).`,
      route: cards[0].route,
    };

    return {
      question,
      normalizedQuestion: normalized,
      intent: 'deal_lookup',
      status: 'answered',
      missingDataReason: 'none',
      answer:
        `Tìm thấy ${cards.length} ưu đãi còn hạn khớp yêu cầu: ${summaryList}.${missingDetailNote} ` +
        'Chạm vào thẻ ưu đãi hoặc nguồn bên dưới để mở chi tiết và mua tích điểm.',
      sources: uniqueSources([
        ...cards.map(offerToSource),
        guideToSource(findDealsGuide),
      ]),
      deals: cards,
      suggestedActions: uniqueActions([
        firstDealAction,
        ASSISTANT_ACTIONS.deals,
        ASSISTANT_ACTIONS.purchase,
      ]),
      provider: this.info,
    };
  }

  private buildReminderProposalResponse(params: {
    question: string;
    normalized: string;
    catalog: AssistantCatalogSnapshot;
    specificTokens: readonly string[];
    scoredOffers: ReadonlyArray<{ offer: AssistantCatalogOffer; tokenHits: number }>;
    hasDirectProductOfferHit: boolean;
    matchedMarketplaces: ReadonlyArray<{ id: string; label: string }>;
    matchedCategories: ReadonlyArray<{ id: string; label: string }>;
    referenceNow: Date;
    timeZone: string;
  }): AssistantResponse {
    const {
      question,
      normalized,
      catalog,
      specificTokens,
      scoredOffers,
      hasDirectProductOfferHit,
      matchedMarketplaces,
      matchedCategories,
      referenceNow,
      timeZone,
    } = params;
    const findDealsGuide = this.getGuide('find-deals')!;

    if (catalog.offers.length === 0) {
      return {
        question,
        normalizedQuestion: normalized,
        intent: 'action_proposal',
        status: 'insufficient_data',
        missingDataReason: 'empty_catalog',
        answer:
          'Danh mục ưu đãi hiện chưa có deal nào để tạo đề xuất nhắc giờ sale. ' +
          'Hệ thống chưa lưu bất kỳ lịch nhắc nào; bạn có thể mở Deal Feed hoặc Đồng hồ săn sale để kiểm tra lại.',
        sources: [guideToSource(findDealsGuide)],
        deals: [],
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.saleClock,
          ASSISTANT_ACTIONS.deals,
        ]),
        proposalDraft: null,
        provider: this.info,
      };
    }

    const candidateDeals = (
      specificTokens.length > 0 && !hasDirectProductOfferHit
        ? []
        : scoredOffers.map(({ offer }) => offer)
    ).filter((offer) => offer.kind === 'deal');

    if (candidateDeals.length === 0) {
      const scopeParts = [
        ...matchedMarketplaces.map((m) => m.label),
        ...matchedCategories.map((c) => c.label),
      ];
      const scopeSuffix = scopeParts.length > 0 ? ` trong phạm vi ${scopeParts.join(' · ')}` : '';
      return {
        question,
        normalizedQuestion: normalized,
        intent: 'action_proposal',
        status: 'insufficient_data',
        missingDataReason: 'no_matching_offers',
        answer:
          `Hiện chưa tìm thấy deal khớp yêu cầu${scopeSuffix} để tạo đề xuất nhắc giờ sale. ` +
          'Chưa có lịch nhắc nào được lưu; bạn có thể chọn ưu đãi đang mở trên Deal Feed hoặc mở Đồng hồ săn sale.',
        sources: [guideToSource(findDealsGuide)],
        deals: [],
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.saleClock,
          ASSISTANT_ACTIONS.deals,
        ]),
        proposalDraft: null,
        provider: this.info,
      };
    }

    const activeDeals = candidateDeals.filter((offer) => !offer.expired);
    if (activeDeals.length === 0) {
      const expiredCards = candidateDeals.slice(0, 2).map(toDealCard);
      const summary = expiredCards
        .map((card) => `${card.title} (${card.marketplaceName} — Đã hết hạn)`)
        .join('; ');
      return {
        question,
        normalizedQuestion: normalized,
        intent: 'action_proposal',
        status: 'insufficient_data',
        missingDataReason: 'only_expired_offers',
        answer:
          `Không thể tạo đề xuất nhắc giờ sale vì ưu đãi khớp yêu cầu đã hết hạn: ${summary}. ` +
          'Chưa có lịch nhắc nào được lưu; hãy chọn một deal còn hạn trên Deal Feed.',
        sources: uniqueSources([
          ...expiredCards.map(offerToSource),
          guideToSource(findDealsGuide),
        ]),
        deals: expiredCards,
        suggestedActions: uniqueActions([
          ASSISTANT_ACTIONS.deals,
          ASSISTANT_ACTIONS.saleClock,
        ]),
        proposalDraft: null,
        provider: this.info,
      };
    }

    const targetOffer = activeDeals[0];
    const targetCard = toDealCard(targetOffer);
    const schedule = resolveProposedReminderSchedule(
      question,
      normalized,
      referenceNow,
      timeZone,
    );

    const proposalDraft: AssistantActionProposalDraft = {
      kind: 'schedule_sale_reminder',
      offerId: targetOffer.id,
      offerTitle: targetOffer.title,
      marketplaceId: targetOffer.marketplaceId,
      marketplaceName: targetOffer.marketplaceName,
      priceVnd: targetOffer.priceVnd,
      valueLabel: targetCard.valueLabel,
      triggerAt: schedule.triggerAt.toISOString(),
      timeZone,
      triggerLabel: schedule.triggerLabel,
      reasonLabel: schedule.reasonLabel,
    };

    const openDealAction: AssistantNavigationAction = {
      id: `open-offer-${targetCard.id}`,
      label: `Xem ưu đãi: ${targetCard.title}`,
      description: `Mở trang chi tiết ${targetCard.title} (${targetCard.marketplaceName}).`,
      route: targetCard.route,
    };

    return {
      question,
      normalizedQuestion: normalized,
      intent: 'action_proposal',
      status: 'action_proposed',
      missingDataReason: 'none',
      answer:
        `Đã chuẩn bị bản xem trước nhắc giờ sale cho ${targetOffer.title} trên ${targetOffer.marketplaceName} ` +
        `(${targetCard.valueLabel}) vào lúc ${schedule.triggerLabel}. ` +
        'Lịch nhắc chưa được lưu cho tới khi bạn bấm xác nhận trong thời hạn phiên.',
      sources: uniqueSources([
        offerToSource(targetCard),
        guideToSource(findDealsGuide),
      ]),
      deals: [targetCard],
      suggestedActions: uniqueActions([
        ASSISTANT_ACTIONS.saleClock,
        openDealAction,
        ASSISTANT_ACTIONS.deals,
      ]),
      proposalDraft,
      provider: this.info,
    };
  }
}
