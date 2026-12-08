'use strict';

const base = '/admin/operations';
const signInSection = document.querySelector('#sign-in');
const signOutBtn = document.querySelector('#sign-out');
const accountNode = document.querySelector('#account');
const accountNameNode = document.querySelector('#account-name');
const statusNode = document.querySelector('#status');
const toolbar = document.querySelector('#toolbar');
const refreshBtn = document.querySelector('#refresh');
const resetMockBtn = document.querySelector('#reset-mock');
const workspace = document.querySelector('#workspace');

const serverTimeNode = document.querySelector('#server-time');
const kpiPrograms = document.querySelector('#kpi-programs');
const kpiRuleVersions = document.querySelector('#kpi-rule-versions');
const kpiLockedTurns = document.querySelector('#kpi-locked-turns');
const kpiCurrentTurns = document.querySelector('#kpi-current-turns');
const kpiPushVersion = document.querySelector('#kpi-push-version');
const kpiLogs = document.querySelector('#kpi-logs');

const activeRuleBadge = document.querySelector('#active-rule-badge');
const ruleForm = document.querySelector('#rule-form');
const programSelect = document.querySelector('#program-select');
const programVersionsNode = document.querySelector('#program-versions');
const programHintNode = document.querySelector('#program-hint');
const programFieldsNode = document.querySelector('#program-fields');
const ruleNoteInput = document.querySelector('#rule-note');
const submitRuleBtn = document.querySelector('#submit-rule');
const participationsHeading = document.querySelector('#participations-heading');
const participationsCount = document.querySelector('#participations-count');
const participationsList = document.querySelector('#participations-list');

const notifVersionBadge = document.querySelector('#notif-version-badge');
const notifVersionsNode = document.querySelector('#notif-versions');
const notificationForm = document.querySelector('#notification-form');
const notifDispatchEnabled = document.querySelector('#notif-dispatch-enabled');
const notifDeliveryPolicy = document.querySelector('#notif-delivery-policy');
const notifCategoriesNode = document.querySelector('#notif-categories');
const notifTitlePrefix = document.querySelector('#notif-title-prefix');
const notifNoteInput = document.querySelector('#notif-note');
const submitNotifConfigBtn = document.querySelector('#submit-notif-config');

const verifyForm = document.querySelector('#verify-form');
const verifyDealSelect = document.querySelector('#verify-deal');
const verifyPriorityCheckbox = document.querySelector('#verify-priority');
const verifyNoteInput = document.querySelector('#verify-note');
const submitVerifyBtn = document.querySelector('#submit-verify');
const replayVerifyBtn = document.querySelector('#replay-verify');
const verifyResultNode = document.querySelector('#verify-result');
const subscribersCountNode = document.querySelector('#subscribers-count');
const subscribersListNode = document.querySelector('#subscribers-list');
const dispatchesCountNode = document.querySelector('#dispatches-count');
const dispatchesListNode = document.querySelector('#dispatches-list');

const historyFilterForm = document.querySelector('#history-filter-form');
const historyScopeSelect = document.querySelector('#history-scope');
const historyQInput = document.querySelector('#history-q');
const resetHistoryFilterBtn = document.querySelector('#reset-history-filter');
const historyCountNode = document.querySelector('#history-count');
const historyListNode = document.querySelector('#history-list');

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'medium',
});

const actionLabels = {
  rule_published: 'Xuất bản phiên bản thể lệ',
  notification_config_updated: 'Cập nhật cấu hình thông báo',
  push_test_dispatched: 'Kiểm tra Mock Push Provider',
};

const suppressionLabels = {
  dispatch_disabled: 'Đang tạm tắt gửi thông báo toàn cục',
  non_priority_filtered: 'Chặn tin thường (chỉ phát deal nổi bật)',
  category_filtered: 'Danh mục đang tắt trong cấu hình quản trị',
};

let token = null;
let cachedPrograms = [];
let cachedNotification = null;
let lastVerificationPayload = null;

function setStatus(message, isError = false) {
  statusNode.textContent = message ?? '';
  if (isError && message) {
    statusNode.setAttribute('data-error', 'true');
  } else {
    statusNode.removeAttribute('data-error');
  }
}

function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  return Number.isFinite(date.getTime()) ? dateFormatter.format(date) : isoString;
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createInputField({ id, label, type = 'text', value = '', min, max, required = true }) {
  const wrapper = createEl('label');
  wrapper.setAttribute('for', id);
  wrapper.textContent = label;
  const input = document.createElement('input');
  input.id = id;
  input.type = type;
  input.required = required;
  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  if (type === 'number') input.step = '1';
  input.value = String(value ?? '');
  wrapper.appendChild(input);
  return wrapper;
}

function createCheckboxField({ id, label, checked }) {
  const wrapper = createEl('label', 'checkbox-row');
  wrapper.setAttribute('for', id);
  const input = document.createElement('input');
  input.id = id;
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  const span = createEl('span', '', label);
  wrapper.append(input, span);
  return wrapper;
}

async function apiRequest(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
  const payload = response.status === 204
    ? null
    : isJson
      ? await response.json()
      : await response.text();
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && payload.message
      ? (Array.isArray(payload.message) ? payload.message.join(' ') : payload.message)
      : `Yêu cầu thất bại (${response.status}).`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return payload;
}

function renderSummary(data) {
  serverTimeNode.textContent = `Giờ máy chủ: ${formatDate(data.serverNow)}`;
  kpiPrograms.textContent = String(data.summary.programCount);
  kpiRuleVersions.textContent = `${data.summary.publishedRuleVersions} phiên bản đã lưu`;
  kpiLockedTurns.textContent = String(data.summary.lockedPreviousParticipations);
  kpiCurrentTurns.textContent = String(data.summary.currentVersionParticipations);
  kpiPushVersion.textContent = `v${data.summary.notificationConfigVersion} · ${
    data.summary.notificationDispatchEnabled ? 'Đang bật' : 'Tạm tắt'
  }`;
  kpiLogs.textContent = `${data.summary.recentLogCount} bản ghi gần nhất`;
}

function selectedProgram() {
  return cachedPrograms.find((p) => p.key === programSelect.value) ?? cachedPrograms[0] ?? null;
}

function renderProgramForm(program) {
  if (!program) return;
  const rule = program.activeRule;
  activeRuleBadge.textContent = `Thể lệ v${rule.version} đang áp dụng`;

  programVersionsNode.replaceChildren(
    ...program.versions.map((ver) =>
      createEl(
        'span',
        `badge ${ver.active ? 'badge-active' : 'badge-muted'}`,
        `v${ver.version}${ver.active ? ' · Đang áp dụng' : ' · Lịch sử'}`,
      ),
    ),
  );

  programHintNode.textContent =
    `Khi xuất bản phiên bản mới (v${rule.version + 1}), mọi ${program.unitLabel.toLowerCase()} đã bắt đầu dưới v${rule.version} giữ nguyên mục tiêu và mức thưởng đã khóa; lượt mới bắt đầu sau thời điểm xuất bản sẽ áp dụng v${rule.version + 1}.`;

  programFieldsNode.replaceChildren();
  const topGrid = createEl('div', 'field-grid');
  topGrid.append(
    createInputField({
      id: 'rule-title',
      label: 'Tên phiên bản thể lệ',
      value: rule.title,
    }),
    createInputField({
      id: 'rule-timezone',
      label: 'Múi giờ chiến dịch (IANA)',
      value: rule.timeZone,
    }),
  );
  programFieldsNode.appendChild(topGrid);

  if (program.key === 'daily-missions') {
    rule.missions.forEach((mission, index) => {
      const box = createEl('div', 'subcard');
      box.dataset.missionKey = mission.key;
      box.dataset.eventKind = mission.eventKind;
      box.dataset.missionDescription = mission.description;
      box.appendChild(
        createEl(
          'div',
          'subcard-title',
          `Nhiệm vụ #${index + 1} (${mission.key} · ${
            mission.eventKind === 'deal_view' ? 'Xem deal còn hạn' : 'Đơn đối soát duyệt'
          })`,
        ),
      );
      box.appendChild(
        createInputField({
          id: `mission-title-${index}`,
          label: 'Tiêu đề nhiệm vụ',
          value: mission.title,
        }),
      );
      const grid = createEl('div', 'field-grid');
      grid.append(
        createInputField({
          id: `mission-target-${index}`,
          label: 'Số lượng mục tiêu cần đạt',
          type: 'number',
          min: 1,
          max: 100,
          value: mission.targetCount,
        }),
        createInputField({
          id: `mission-reward-${index}`,
          label: 'Điểm khả dụng thưởng',
          type: 'number',
          min: 1,
          max: 1000000,
          value: mission.rewardPoints,
        }),
      );
      box.appendChild(grid);
      if (mission.eventKind === 'qualifying_order') {
        box.appendChild(
          createInputField({
            id: `mission-min-order-${index}`,
            label: 'Ngưỡng điểm đơn đối soát tối thiểu',
            type: 'number',
            min: 1,
            max: 1000000,
            value: mission.minOrderPoints,
          }),
        );
      }
      programFieldsNode.appendChild(box);
    });
  } else if (program.key === 'friend-referrals') {
    const grid1 = createEl('div', 'field-grid');
    grid1.append(
      createInputField({
        id: 'ref-target-orders',
        label: 'Số đơn hợp lệ mục tiêu',
        type: 'number',
        min: 1,
        max: 20,
        value: rule.targetOrders,
      }),
      createInputField({
        id: 'ref-min-points',
        label: 'Ngưỡng điểm đơn hợp lệ tối thiểu',
        type: 'number',
        min: 1,
        max: 1000000,
        value: rule.minOrderPoints,
      }),
    );
    const grid2 = createEl('div', 'field-grid');
    grid2.append(
      createInputField({
        id: 'ref-inviter-points',
        label: 'Điểm thưởng người giới thiệu',
        type: 'number',
        min: 0,
        max: 1000000,
        value: rule.inviterRewardPoints,
      }),
      createInputField({
        id: 'ref-invitee-points',
        label: 'Điểm thưởng người được giới thiệu',
        type: 'number',
        min: 0,
        max: 1000000,
        value: rule.inviteeRewardPoints,
      }),
    );
    const grid3 = createEl('div', 'field-grid');
    grid3.append(
      createInputField({
        id: 'ref-completion-hours',
        label: 'Thời hạn hoàn thành (giờ)',
        type: 'number',
        min: 1,
        max: 8760,
        value: rule.completionHours,
      }),
      createInputField({
        id: 'ref-max-referrals',
        label: 'Giới hạn lượt mỗi tài khoản',
        type: 'number',
        min: 1,
        max: 10000,
        value: rule.maxReferralsPerInviter,
      }),
    );
    programFieldsNode.append(grid1, grid2, grid3);
  } else if (program.key === 'deal-shares') {
    programFieldsNode.appendChild(
      createCheckboxField({
        id: 'share-enabled',
        label: 'Đang bật chiến dịch chia sẻ deal (Bảng vàng Đợt 1)',
        checked: rule.enabled,
      }),
    );
    programFieldsNode.appendChild(
      createInputField({
        id: 'share-description',
        label: 'Mô tả chiến dịch',
        value: rule.description,
      }),
    );
    const grid1 = createEl('div', 'field-grid');
    grid1.append(
      createInputField({
        id: 'share-min-points',
        label: 'Ngưỡng điểm đơn tối thiểu',
        type: 'number',
        min: 1,
        max: 1000000,
        value: rule.minOrderPoints,
      }),
      createInputField({
        id: 'share-reward-points',
        label: 'Điểm thưởng người chia sẻ / đơn',
        type: 'number',
        min: 1,
        max: 1000000,
        value: rule.sharerRewardPoints,
      }),
    );
    const grid2 = createEl('div', 'field-grid');
    grid2.append(
      createInputField({
        id: 'share-attribution-hours',
        label: 'Thời hạn ghi nhận đơn sau mở link (giờ)',
        type: 'number',
        min: 1,
        max: 8760,
        value: rule.attributionHours,
      }),
      createInputField({
        id: 'share-max-orders',
        label: 'Giới hạn đơn thưởng / người chia sẻ',
        type: 'number',
        min: 1,
        max: 10000,
        value: rule.maxRewardedOrdersPerSharer,
      }),
    );
    programFieldsNode.append(grid1, grid2);
  } else if (program.key === 'daily-checkin') {
    programFieldsNode.appendChild(
      createInputField({
        id: 'checkin-daily-points',
        label: '7 mốc điểm ngày trong kỳ (phân tách bằng dấu phẩy)',
        value: rule.dailyPoints.join(', '),
      }),
    );
    rule.tiers.forEach((tier, index) => {
      const box = createEl('div', 'subcard');
      box.dataset.tierKey = tier.key;
      box.dataset.tierName = tier.name;
      box.dataset.tierBenefits = tier.benefits;
      box.appendChild(createEl('div', 'subcard-title', `Hạng ${tier.name} (${tier.key})`));
      const grid = createEl('div', 'field-grid');
      grid.append(
        createInputField({
          id: `tier-min-${index}`,
          label: 'Ngưỡng điểm xét hạng tối thiểu',
          type: 'number',
          min: 0,
          max: 1000000,
          value: tier.minPoints,
        }),
        createInputField({
          id: `tier-bonus-${index}`,
          label: 'Điểm cộng thêm mỗi ngày điểm danh',
          type: 'number',
          min: 0,
          max: 1000000,
          value: tier.bonusPoints,
        }),
      );
      box.appendChild(grid);
      programFieldsNode.appendChild(box);
    });
  } else if (program.key === 'community-missions') {
    programFieldsNode.appendChild(
      createCheckboxField({
        id: 'comm-allow-create',
        label: 'Cho phép thành viên tạo nhiệm vụ cộng đồng mới',
        checked: rule.allowMemberCreate,
      }),
    );
    const grid = createEl('div', 'field-grid');
    grid.append(
      createInputField({
        id: 'comm-reward-points',
        label: 'Điểm thưởng nhiệm vụ do thành viên tạo',
        type: 'number',
        min: 1,
        max: 1000000,
        value: rule.memberRewardPoints,
      }),
      createInputField({
        id: 'comm-max-claims',
        label: 'Giới hạn số suất nhận tối đa',
        type: 'number',
        min: 1,
        max: 500,
        value: rule.maxClaimsLimit,
      }),
    );
    programFieldsNode.append(
      grid,
      createInputField({
        id: 'comm-supplement-hours',
        label: 'Thời hạn bổ sung minh chứng (giờ)',
        type: 'number',
        min: 1,
        max: 720,
        value: rule.supplementHours,
      }),
    );
  } else if (program.key === 'reward-events') {
    programFieldsNode.appendChild(
      createCheckboxField({
        id: 'event-enabled',
        label: `Đang mở tham gia ${rule.eventTitle}`,
        checked: rule.enabled,
      }),
    );
    programFieldsNode.appendChild(
      createInputField({
        id: 'event-turns-per-day',
        label: 'Số lượt chơi tối đa mỗi ngày chiến dịch',
        type: 'number',
        min: 1,
        max: 20,
        value: rule.turnsPerDay,
      }),
    );
    rule.outcomes.forEach((outcome, index) => {
      const box = createEl('div', 'subcard');
      box.dataset.outcomeKey = outcome.key;
      box.appendChild(createEl('div', 'subcard-title', `Kết quả #${index + 1} (${outcome.key})`));
      box.appendChild(
        createInputField({
          id: `outcome-label-${index}`,
          label: 'Nhãn hiển thị kết quả',
          value: outcome.label,
        }),
      );
      const grid = createEl('div', 'field-grid');
      grid.append(
        createInputField({
          id: `outcome-points-${index}`,
          label: 'Điểm khả dụng thưởng',
          type: 'number',
          min: 0,
          max: 1000000,
          value: outcome.rewardPoints,
        }),
        createInputField({
          id: `outcome-weight-${index}`,
          label: 'Trọng số xuất hiện',
          type: 'number',
          min: 1,
          max: 1000,
          value: outcome.weight,
        }),
      );
      box.appendChild(grid);
      programFieldsNode.appendChild(box);
    });
  }

  renderParticipations(program);
}

function renderParticipations(program) {
  participationsHeading.textContent = `Đối chiếu ${program.unitLabel.toLowerCase()} (đã bắt đầu vs bản mới)`;
  participationsCount.textContent = `${program.participations.length} lượt gần nhất`;
  participationsList.replaceChildren();

  if (program.participations.length === 0) {
    participationsList.appendChild(
      createEl(
        'p',
        'empty-state',
        `Chưa có ${program.unitLabel.toLowerCase()} nào được ghi nhận. Hãy mở app Flutter để bắt đầu một lượt trước và sau khi xuất bản thể lệ mới.`,
      ),
    );
    return;
  }

  for (const item of program.participations) {
    const card = createEl('article', 'item-card');
    const head = createEl('div', 'card-head');
    head.appendChild(createEl('strong', '', `${item.accountName} · ${item.label}`));
    const badge = createEl(
      'span',
      `badge ${item.lockedToPreviousVersion ? 'badge-locked' : 'badge-active'}`,
      item.lockedToPreviousVersion
        ? `Giữ thể lệ v${item.ruleVersion} đã bắt đầu`
        : `Áp dụng thể lệ hiện hành v${item.ruleVersion}`,
    );
    head.appendChild(badge);
    card.appendChild(head);
    card.appendChild(
      createEl(
        'p',
        'byline',
        `Tiến độ / Trạng thái: ${item.progressLabel} (${item.status}) · Quyền lợi khóa: ${item.rewardSummary} · Bắt đầu: ${formatDate(item.startedAt)}`,
      ),
    );
    participationsList.appendChild(card);
  }
}

function collectRulePayload(program) {
  const title = document.querySelector('#rule-title').value.trim();
  const timeZone = document.querySelector('#rule-timezone').value.trim();
  const note = ruleNoteInput.value.trim();

  if (program.key === 'daily-missions') {
    const boxes = [...programFieldsNode.querySelectorAll('.subcard')];
    const missions = boxes.map((box, index) => {
      const eventKind = box.dataset.eventKind;
      return {
        key: box.dataset.missionKey,
        title: document.querySelector(`#mission-title-${index}`).value.trim(),
        description: box.dataset.missionDescription,
        eventKind,
        targetCount: Number(document.querySelector(`#mission-target-${index}`).value),
        minOrderPoints:
          eventKind === 'qualifying_order'
            ? Number(document.querySelector(`#mission-min-order-${index}`).value)
            : 0,
        rewardPoints: Number(document.querySelector(`#mission-reward-${index}`).value),
      };
    });
    return { title, timeZone, missions, note };
  }

  if (program.key === 'friend-referrals') {
    return {
      title,
      timeZone,
      targetOrders: Number(document.querySelector('#ref-target-orders').value),
      minOrderPoints: Number(document.querySelector('#ref-min-points').value),
      inviterRewardPoints: Number(document.querySelector('#ref-inviter-points').value),
      inviteeRewardPoints: Number(document.querySelector('#ref-invitee-points').value),
      completionHours: Number(document.querySelector('#ref-completion-hours').value),
      maxReferralsPerInviter: Number(document.querySelector('#ref-max-referrals').value),
      note,
    };
  }

  if (program.key === 'deal-shares') {
    return {
      campaignKey: 'bang-vang-dot-1',
      enabled: document.querySelector('#share-enabled').checked,
      title,
      description: document.querySelector('#share-description').value.trim(),
      timeZone,
      minOrderPoints: Number(document.querySelector('#share-min-points').value),
      sharerRewardPoints: Number(document.querySelector('#share-reward-points').value),
      attributionHours: Number(document.querySelector('#share-attribution-hours').value),
      maxRewardedOrdersPerSharer: Number(document.querySelector('#share-max-orders').value),
      note,
    };
  }

  if (program.key === 'daily-checkin') {
    const rawDaily = document.querySelector('#checkin-daily-points').value;
    const dailyPoints = rawDaily
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '')
      .map((part) => Number(part));
    const boxes = [...programFieldsNode.querySelectorAll('.subcard')];
    const tiers = boxes.map((box, index) => ({
      key: box.dataset.tierKey,
      name: box.dataset.tierName,
      minPoints: Number(document.querySelector(`#tier-min-${index}`).value),
      bonusPoints: Number(document.querySelector(`#tier-bonus-${index}`).value),
      benefits: box.dataset.tierBenefits,
    }));
    return { title, timeZone, dailyPoints, tiers, note };
  }

  if (program.key === 'community-missions') {
    return {
      title,
      timeZone,
      allowMemberCreate: document.querySelector('#comm-allow-create').checked,
      memberRewardPoints: Number(document.querySelector('#comm-reward-points').value),
      maxClaimsLimit: Number(document.querySelector('#comm-max-claims').value),
      supplementHours: Number(document.querySelector('#comm-supplement-hours').value),
      note,
    };
  }

  const boxes = [...programFieldsNode.querySelectorAll('.subcard')];
  const outcomes = boxes.map((box, index) => ({
    key: box.dataset.outcomeKey,
    label: document.querySelector(`#outcome-label-${index}`).value.trim(),
    rewardPoints: Number(document.querySelector(`#outcome-points-${index}`).value),
    weight: Number(document.querySelector(`#outcome-weight-${index}`).value),
  }));
  return {
    eventKey: 'vong-quay-san-sale-mau',
    enabled: document.querySelector('#event-enabled').checked,
    title,
    timeZone,
    turnsPerDay: Number(document.querySelector('#event-turns-per-day').value),
    outcomes,
    note,
  };
}

function renderNotificationWorkspace(notification) {
  cachedNotification = notification;
  const config = notification.config;
  notifVersionBadge.textContent = `Push v${config.version} · ${
    config.dispatchEnabled ? 'Đang bật' : 'Tạm tắt'
  }`;
  notifVersionBadge.className = `badge ${config.dispatchEnabled ? 'badge-active' : 'badge-suppressed'}`;

  notifVersionsNode.replaceChildren(
    ...notification.versions.map((ver) =>
      createEl(
        'span',
        `badge ${ver.active ? 'badge-active' : 'badge-muted'}`,
        `v${ver.version} · ${ver.dispatchEnabled ? 'Bật' : 'Tắt'} · ${
          ver.deliveryPolicy === 'priority_only' ? 'Chỉ nổi bật' : 'Theo thành viên'
        }`,
      ),
    ),
  );

  notifDispatchEnabled.checked = config.dispatchEnabled;
  notifDeliveryPolicy.value = config.deliveryPolicy;
  notifTitlePrefix.value = config.titlePrefix ?? '';

  const allowedSet = new Set(config.allowedCategoryIds);
  notifCategoriesNode.replaceChildren(
    ...notification.categories.map((cat) => {
      const label = createEl('label', 'checkbox-row');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = cat.id;
      input.checked = allowedSet.has(cat.id);
      label.append(input, createEl('span', '', `${cat.name} (${cat.id})`));
      return label;
    }),
  );

  const previousDeal = verifyDealSelect.value;
  verifyDealSelect.replaceChildren(
    ...notification.deals.map((deal) => {
      const option = document.createElement('option');
      option.value = deal.id;
      option.textContent = `${deal.title} · ${deal.categoryName} (${deal.marketplaceName}${
        deal.expired ? ' · đã hết hạn' : ''
      })`;
      return option;
    }),
  );
  if (previousDeal && notification.deals.some((d) => d.id === previousDeal)) {
    verifyDealSelect.value = previousDeal;
  }

  subscribersCountNode.textContent = `${notification.subscribers.length} tài khoản mẫu`;
  subscribersListNode.replaceChildren(
    ...notification.subscribers.map((sub) => {
      const card = createEl('div', 'item-card');
      const head = createEl('div', 'card-head');
      head.append(
        createEl('strong', '', sub.displayName),
        createEl(
          'span',
          `badge ${sub.enabled ? 'badge-active' : 'badge-muted'}`,
          sub.enabled
            ? `Đang bật · ${sub.level === 'priority' ? 'Chỉ deal nổi bật' : 'Tất cả deal'}`
            : 'Đang tắt thông báo',
        ),
      );
      const followed = sub.followedCategories.length > 0
        ? sub.followedCategories.map((c) => c.name).join(', ')
        : 'Chưa theo dõi danh mục';
      card.append(
        head,
        createEl('p', 'byline', `Theo dõi: ${followed} · Hộp thông báo: ${sub.inboxCount} tin`),
      );
      return card;
    }),
  );

  dispatchesCountNode.textContent = `${notification.recentDispatches.length} sự kiện gần nhất`;
  dispatchesListNode.replaceChildren();
  if (notification.recentDispatches.length === 0) {
    dispatchesListNode.appendChild(
      createEl('p', 'empty-state', 'Chưa có sự kiện nào phát qua Mock Push Provider.'),
    );
  } else {
    for (const ev of notification.recentDispatches) {
      const card = createEl('div', 'item-card');
      const head = createEl('div', 'card-head');
      head.append(
        createEl('strong', '', `${ev.title} (${ev.categoryName})`),
        createEl(
          'span',
          `badge ${ev.suppressionReason ? 'badge-suppressed' : 'badge-active'}`,
          ev.suppressionReason
            ? `Bị chặn · ${suppressionLabels[ev.suppressionReason] ?? ev.suppressionReason}`
            : `Đã giao ${ev.deliveredCount} hộp thư · Push v${ev.configVersion}`,
        ),
      );
      card.append(
        head,
        createEl(
          'p',
          'byline',
          `Mã sự kiện: ${ev.id} · ${ev.priority ? 'Deal nổi bật' : 'Tin thường'} · ${formatDate(ev.occurredAt)}`,
        ),
      );
      dispatchesListNode.appendChild(card);
    }
  }
}

function renderVerificationResult(verification) {
  verifyResultNode.hidden = false;
  if (verification.suppressionReason) {
    verifyResultNode.setAttribute('data-suppressed', 'true');
  } else {
    verifyResultNode.removeAttribute('data-suppressed');
  }

  verifyResultNode.replaceChildren();
  const titleText =
    verification.outcome === 'duplicate'
      ? `Phát lại sự kiện trùng mã (${verification.eventId}) — giữ nguyên kết quả trước đó, không gửi trùng.`
      : verification.suppressionReason
        ? `Mock Push Provider đã chặn sự kiện theo cấu hình v${verification.configVersion}: ${
            suppressionLabels[verification.suppressionReason] ?? verification.suppressionReason
          } (0 tài khoản nhận).`
        : `Mock Push Provider đã phát "${verification.formattedTitle}" theo cấu hình v${verification.configVersion} tới ${verification.deliveredCount} hộp thông báo local.`;

  verifyResultNode.appendChild(createEl('strong', '', titleText));
  for (const rec of verification.recipients) {
    verifyResultNode.appendChild(
      createEl(
        'div',
        'byline',
        `• ${rec.displayName}: ${rec.delivered ? 'NHẬN TIN' : 'BỎ QUA'} — ${rec.reason}`,
      ),
    );
  }
}

function renderHistory(logs) {
  historyCountNode.textContent = `${logs.length} bản ghi`;
  historyListNode.replaceChildren();
  if (logs.length === 0) {
    historyListNode.appendChild(
      createEl('p', 'empty-state', 'Chưa có bản ghi nhật ký quản trị khớp bộ lọc.'),
    );
    return;
  }

  for (const entry of logs) {
    const item = createEl('article', 'log-entry');
    const head = createEl('div', 'card-head');
    const left = createEl('div', 'badge-group');
    left.append(
      createEl(
        'span',
        `badge ${entry.scope === 'rule' ? 'badge-rule' : 'badge-notif'}`,
        actionLabels[entry.action] ?? entry.action,
      ),
      createEl('strong', '', entry.targetTitle),
    );
    const versionLabel = entry.previousVersion && entry.previousVersion !== entry.newVersion
      ? `v${entry.previousVersion} → v${entry.newVersion}`
      : `v${entry.newVersion}`;
    head.append(left, createEl('span', 'badge badge-muted', versionLabel));
    item.appendChild(head);

    item.appendChild(
      createEl(
        'p',
        'byline',
        `${entry.actorName} (${entry.actorRole}) · ${formatDate(entry.recordedAt)} · Trường cập nhật: ${
          entry.changedFields.join(', ') || '—'
        }`,
      ),
    );
    item.appendChild(createEl('p', 'note-line', entry.note));
    historyListNode.appendChild(item);
  }
}

async function loadHistory() {
  const params = new URLSearchParams();
  if (historyScopeSelect.value !== 'all') params.set('scope', historyScopeSelect.value);
  if (historyQInput.value.trim()) params.set('q', historyQInput.value.trim());
  const qs = params.toString();
  const data = await apiRequest(`${base}/history${qs ? `?${qs}` : ''}`);
  renderHistory(data.logs);
}

async function loadWorkspace() {
  const data = await apiRequest(`${base}/overview`);
  cachedPrograms = data.programs;
  renderSummary(data);

  if (!cachedPrograms.some((p) => p.key === programSelect.value) && cachedPrograms[0]) {
    programSelect.value = cachedPrograms[0].key;
  }
  renderProgramForm(selectedProgram());
  renderNotificationWorkspace(data.notification);
  await loadHistory();
}

signInSection.addEventListener('click', async (event) => {
  const button = event.target.closest('button[value]');
  if (!button) return;
  setStatus('Đang xác thực phiên đăng nhập thử…');
  try {
    const session = await apiRequest('/auth/session', {
      method: 'POST',
      body: { credential: button.value },
    });
    token = session.token;
    accountNameNode.textContent = `${session.account.displayName} (${session.account.role})`;
    accountNode.hidden = false;
    signInSection.hidden = true;
    await loadWorkspace();
    toolbar.hidden = false;
    workspace.hidden = false;
    setStatus(`Đã mở không gian cấu hình thể lệ và thông báo cho ${session.account.displayName}.`);
  } catch (error) {
    toolbar.hidden = true;
    workspace.hidden = true;
    setStatus(error.message, true);
  }
});

signOutBtn.addEventListener('click', async () => {
  try {
    if (token) await apiRequest('/auth/session', { method: 'DELETE' });
  } catch (_) {
    // Ignore session cleanup failures on local sign-out.
  }
  token = null;
  lastVerificationPayload = null;
  replayVerifyBtn.hidden = true;
  verifyResultNode.hidden = true;
  accountNode.hidden = true;
  toolbar.hidden = true;
  workspace.hidden = true;
  signInSection.hidden = false;
  setStatus('Đã đăng xuất khỏi trang quản trị.');
});

refreshBtn.addEventListener('click', async () => {
  try {
    await loadWorkspace();
    setStatus('Đã làm mới trạng thái thể lệ, cấu hình thông báo và nhật ký.');
  } catch (error) {
    setStatus(error.message, true);
  }
});

resetMockBtn.addEventListener('click', async () => {
  try {
    await apiRequest(`${base}/mock-reset`, {
      method: 'POST',
      body: { reset: true },
    });
    await loadWorkspace();
    setStatus('Đã khôi phục phiên bản v1 mặc định cho toàn bộ thể lệ và cấu hình gửi thông báo.');
  } catch (error) {
    setStatus(error.message, true);
  }
});

programSelect.addEventListener('change', () => {
  renderProgramForm(selectedProgram());
});

ruleForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const program = selectedProgram();
  if (!program) return;
  submitRuleBtn.disabled = true;
  try {
    const payload = collectRulePayload(program);
    const result = await apiRequest(`${base}/rules/${program.key}/publish`, {
      method: 'POST',
      body: payload,
    });
    ruleNoteInput.value = '';
    await loadWorkspace();
    setStatus(
      `Đã xuất bản ${program.name} v${result.program.activeRule.version} và lưu nhật ký quản trị.`,
    );
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    submitRuleBtn.disabled = false;
  }
});

notificationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  submitNotifConfigBtn.disabled = true;
  try {
    const allowedCategoryIds = [
      ...notifCategoriesNode.querySelectorAll('input[type="checkbox"]:checked'),
    ].map((input) => input.value);
    const result = await apiRequest(`${base}/notifications/config`, {
      method: 'PUT',
      body: {
        dispatchEnabled: notifDispatchEnabled.checked,
        deliveryPolicy: notifDeliveryPolicy.value,
        allowedCategoryIds,
        titlePrefix: notifTitlePrefix.value.trim(),
        note: notifNoteInput.value.trim(),
      },
    });
    notifNoteInput.value = '';
    await loadWorkspace();
    setStatus(
      `Đã lưu cấu hình gửi thông báo v${result.config.version} và ghi nhận vào nhật ký quản trị.`,
    );
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    submitNotifConfigBtn.disabled = false;
  }
});

async function dispatchVerification(explicitEventId) {
  submitVerifyBtn.disabled = true;
  replayVerifyBtn.disabled = true;
  try {
    const payload = explicitEventId && lastVerificationPayload
      ? { ...lastVerificationPayload, eventId: explicitEventId }
      : {
          dealId: verifyDealSelect.value,
          priority: verifyPriorityCheckbox.checked,
          note: verifyNoteInput.value.trim(),
        };
    const result = await apiRequest(`${base}/notifications/verify`, {
      method: 'POST',
      body: payload,
    });
    lastVerificationPayload = {
      eventId: result.verification.eventId,
      dealId: result.verification.dealId,
      priority: result.verification.priority,
      note: payload.note,
    };
    replayVerifyBtn.hidden = false;
    renderVerificationResult(result.verification);
    if (!explicitEventId) verifyNoteInput.value = '';
    await loadWorkspace();
    setStatus(
      result.verification.outcome === 'duplicate'
        ? 'Đã kiểm tra phát lại cùng mã sự kiện (duplicate): không phát trùng thông báo.'
        : 'Đã xác minh cấu hình thông báo qua Mock Push Provider và ghi nhật ký quản trị.',
    );
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    submitVerifyBtn.disabled = false;
    replayVerifyBtn.disabled = false;
  }
}

verifyForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  await dispatchVerification(null);
});

replayVerifyBtn.addEventListener('click', async () => {
  if (!lastVerificationPayload) return;
  await dispatchVerification(lastVerificationPayload.eventId);
});

historyFilterForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await loadHistory();
  } catch (error) {
    setStatus(error.message, true);
  }
});

resetHistoryFilterBtn.addEventListener('click', async () => {
  historyScopeSelect.value = 'all';
  historyQInput.value = '';
  try {
    await loadHistory();
  } catch (error) {
    setStatus(error.message, true);
  }
});

