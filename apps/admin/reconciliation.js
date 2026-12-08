'use strict';

const base = '/admin/reconciliation';
const signIn = document.querySelector('#sign-in');
const signOut = document.querySelector('#sign-out');
const accountNode = document.querySelector('#account');
const accountName = document.querySelector('#account-name');
const statusNode = document.querySelector('#status');
const toolbar = document.querySelector('#toolbar');
const refreshBtn = document.querySelector('#refresh');
const workspace = document.querySelector('#workspace');

const tabOrders = document.querySelector('#tab-orders');
const tabComplaints = document.querySelector('#tab-complaints');
const panelOrders = document.querySelector('#panel-orders');
const panelComplaints = document.querySelector('#panel-complaints');

const orderFilterForm = document.querySelector('#order-filter-form');
const orderSearch = document.querySelector('#order-search');
const orderMarketplace = document.querySelector('#order-marketplace');
const orderStatus = document.querySelector('#order-status');
const resetOrderFilterBtn = document.querySelector('#reset-order-filter');
const ordersCount = document.querySelector('#orders-count');
const ordersList = document.querySelector('#orders-list');
const orderDetailPanel = document.querySelector('#order-detail-panel');

const complaintFilterForm = document.querySelector('#complaint-filter-form');
const complaintSearch = document.querySelector('#complaint-search');
const complaintKind = document.querySelector('#complaint-kind');
const complaintMarketplace = document.querySelector('#complaint-marketplace');
const complaintStatus = document.querySelector('#complaint-status');
const resetComplaintFilterBtn = document.querySelector('#reset-complaint-filter');
const complaintsCount = document.querySelector('#complaints-count');
const complaintsList = document.querySelector('#complaints-list');
const complaintDetailPanel = document.querySelector('#complaint-detail-panel');

const historyFilterForm = document.querySelector('#history-filter-form');
const historySearch = document.querySelector('#history-search');
const historyKind = document.querySelector('#history-kind');
const historyList = document.querySelector('#history-list');

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'medium',
});
const pointsFormatter = new Intl.NumberFormat('vi-VN');

const orderStatusMeta = {
  pending: { label: 'Chờ duyệt', badge: 'badge-pending' },
  approved: { label: 'Đã duyệt điểm', badge: 'badge-approved' },
  rejected: { label: 'Bị từ chối', badge: 'badge-rejected' },
  returned: { label: 'Đã hoàn hàng', badge: 'badge-warn' },
  unmatched: { label: 'Chưa khớp lượt nhấp', badge: 'badge-warn' },
};

const complaintStatusMeta = {
  submitted: { label: 'Đã gửi', badge: 'badge-neutral' },
  under_review: { label: 'Đang kiểm tra', badge: 'badge-pending' },
  evidence_requested: { label: 'Cần bổ sung minh chứng', badge: 'badge-warn' },
  evidence_received: { label: 'Đã bổ sung minh chứng', badge: 'badge-neutral' },
  resolved: { label: 'Đã có kết luận', badge: 'badge-approved' },
};

const auditActionLabels = {
  reconcile_approved: 'Đối soát duyệt dòng đơn',
  reconcile_rejected: 'Đối soát từ chối dòng đơn',
  reconcile_returned: 'Đối soát hoàn dòng đơn',
  complaint_review: 'Tiếp nhận kiểm tra khiếu nại',
  complaint_request_evidence: 'Yêu cầu bổ sung minh chứng',
  complaint_approved: 'Chấp nhận khiếu nại',
  complaint_rejected: 'Từ chối khiếu nại',
};

let token;
let selectedOrderId = null;
let selectedComplaintId = null;
let lastAppliedOrderEvent = null; // { orderId, payload }
let lastComplaintResponse = null; // { complaintId, payload }
let lastComplaintDecision = null; // { complaintId, payload }
const objectUrls = new Set();

function newRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function revokeAllObjectUrls() {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.clear();
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function timeNode(isoString) {
  const node = element('time', dateFormatter.format(new Date(isoString)));
  node.dateTime = isoString;
  return node;
}

function badgeNode(text, variant) {
  return element('span', text, `badge ${variant}`);
}

function formatPoints(points) {
  const sign = points > 0 ? '+' : '';
  return `${sign}${pointsFormatter.format(points)} điểm`;
}

async function api(path, { method, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (response.ok) return response;

  const data = await response.json().catch(() => null);
  const messages = {
    401: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
    403: 'Tài khoản này không có quyền đối soát đơn và xử lý khiếu nại.',
    404: data?.message ?? 'Không tìm thấy đơn hoặc hồ sơ yêu cầu.',
    409: data?.message ?? 'Trạng thái dữ liệu đã thay đổi. Hãy làm mới trước khi thao tác.',
  };
  const message = Array.isArray(data?.message)
    ? data.message.join(' ')
    : (messages[response.status] ?? data?.message ?? 'Không thể hoàn tất yêu cầu.');
  const error = new Error(message);
  error.status = response.status;
  throw error;
}

function activateTab(tabName) {
  const isOrders = tabName === 'orders';
  tabOrders.setAttribute('aria-selected', String(isOrders));
  tabComplaints.setAttribute('aria-selected', String(!isOrders));
  tabOrders.tabIndex = isOrders ? 0 : -1;
  tabComplaints.tabIndex = isOrders ? -1 : 0;
  panelOrders.hidden = !isOrders;
  panelComplaints.hidden = isOrders;
}

tabOrders.addEventListener('click', () => activateTab('orders'));
tabComplaints.addEventListener('click', () => activateTab('complaints'));
for (const tab of [tabOrders, tabComplaints]) {
  tab.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = tab === tabOrders ? tabComplaints : tabOrders;
      activateTab(next === tabOrders ? 'orders' : 'complaints');
      next.focus();
    }
  });
}

function clearSession() {
  token = undefined;
  selectedOrderId = null;
  selectedComplaintId = null;
  lastAppliedOrderEvent = null;
  lastComplaintResponse = null;
  lastComplaintDecision = null;
  revokeAllObjectUrls();
  signIn.hidden = false;
  accountNode.hidden = true;
  toolbar.hidden = true;
  workspace.hidden = true;
  ordersList.replaceChildren();
  complaintsList.replaceChildren();
  historyList.replaceChildren();
}

async function run(work) {
  signIn.inert = workspace.inert = true;
  signOut.disabled = refreshBtn.disabled = true;
  statusNode.textContent = '';
  delete statusNode.dataset.error;
  try {
    const message = await work();
    if (message) statusNode.textContent = message;
  } catch (error) {
    if (error.status === 401) clearSession();
    if (error.status === 403) {
      toolbar.hidden = true;
      workspace.hidden = true;
      ordersList.replaceChildren();
      complaintsList.replaceChildren();
      historyList.replaceChildren();
    }
    statusNode.dataset.error = '';
    statusNode.textContent = error.message || 'Không thể kết nối máy chủ. Hãy thử lại.';
  } finally {
    signIn.inert = workspace.inert = false;
    signOut.disabled = refreshBtn.disabled = false;
  }
}

function orderBadge(order) {
  if (!order.matched) {
    return badgeNode(orderStatusMeta.unmatched.label, orderStatusMeta.unmatched.badge);
  }
  const meta = orderStatusMeta[order.status] ?? orderStatusMeta.pending;
  return badgeNode(meta.label, meta.badge);
}

function complaintBadge(complaint) {
  if (complaint.status === 'resolved' && complaint.decision) {
    return complaint.decision.outcome === 'approved'
      ? badgeNode('Đã duyệt khiếu nại', 'badge-approved')
      : badgeNode('Đã từ chối khiếu nại', 'badge-rejected');
  }
  const meta = complaintStatusMeta[complaint.status] ?? complaintStatusMeta.submitted;
  return badgeNode(meta.label, meta.badge);
}

function renderOrderCard(order) {
  const card = element('article', undefined, 'record-card');
  card.dataset.orderId = order.id;
  if (order.id === selectedOrderId) card.dataset.selected = 'true';

  const head = element('div', undefined, 'card-head');
  const titleWrap = element('div');
  titleWrap.append(element('h3', `${order.productName} · Dòng #${order.sourceLineId}`));
  const meta = element('p', undefined, 'byline');
  meta.append(
    element('code', order.orderNumber),
    ` · ${order.marketplaceName} · ${order.points} điểm · Phiên bản nguồn v${order.sourceVersion}`,
  );
  titleWrap.append(meta);
  head.append(titleWrap, orderBadge(order));
  card.append(head);

  const ownerText = order.owner
    ? `Chủ đơn: ${order.owner.displayName} (${order.owner.subject}) · Sự kiện đối tác: ${order.eventCount}`
    : 'Chưa gắn tài khoản (thiếu tham số lượt nhấp Noti)';
  card.append(element('p', ownerText, 'byline'));

  const actions = element('div', undefined, 'actions');
  const openBtn = element('button', 'Xem & đối soát', 'small primary');
  openBtn.type = 'button';
  openBtn.addEventListener('click', () => run(() => selectOrder(order.id)));
  actions.append(openBtn);

  for (const linked of order.linkedComplaints || []) {
    const caseBtn = element('button', `Hồ sơ ${linked.code}`, 'small');
    caseBtn.type = 'button';
    caseBtn.addEventListener('click', () =>
      run(async () => {
        activateTab('complaints');
        await selectComplaint(linked.id);
      }),
    );
    actions.append(caseBtn);
  }
  card.append(actions);
  return card;
}

function renderOrderDetail(data) {
  const { order, mockFeed, events, ledgerEntries, auditLogs } = data;
  orderDetailPanel.replaceChildren();

  const head = element('div', undefined, 'card-head');
  head.append(
    element('h2', `${order.productName} · Dòng #${order.sourceLineId}`),
    orderBadge(order),
  );
  orderDetailPanel.append(head);

  const info = element('div', undefined, 'callout');
  const lineCode = element('p');
  lineCode.append('Mã đơn: ', element('code', order.orderNumber), ' · Sàn: ', element('strong', order.marketplaceName));
  info.append(lineCode);
  info.append(
    element(
      'p',
      `Điểm dòng đơn: ${order.points} điểm · Phiên bản nguồn hiện tại: v${order.sourceVersion} · Chính sách hoàn: ${order.returnPolicy}`,
      'byline',
    ),
  );
  if (order.clickId) {
    const clickP = element('p', 'Mã lượt nhấp khớp: ', 'byline');
    clickP.append(element('code', order.clickId));
    info.append(clickP);
  }
  if (order.owner) {
    const w = order.owner.wallet;
    info.append(
      element(
        'p',
        `Chủ tài khoản: ${order.owner.displayName} (${order.owner.subject}) — Ví điểm hiện tại: ${w.available} khả dụng · ${w.pending} chờ duyệt · ${w.pointsDebt} cần bù`,
      ),
    );
  } else {
    info.append(
      element(
        'p',
        'Dòng đơn này do sàn báo cáo nhưng không có mã lượt nhấp khớp tài khoản. Xử lý bù điểm qua Hồ sơ khiếu nại của người mua.',
      ),
    );
  }
  orderDetailPanel.append(info);

  // Mock Partner Feed & Reconcile Form
  const mockBox = element('div', undefined, 'sub-box');
  mockBox.append(element('h3', 'Báo cáo & sự kiện đối tác mock (MockAffiliateProvider)'));
  mockBox.append(element('p', mockFeed.partnerSummary, 'byline'));

  if (order.matched) {
    const presetBar = element('div', undefined, 'actions');
    const form = element('form');
    form.id = 'reconcile-event-form';

    const eventIdInput = element('input');
    eventIdInput.id = 'event-id-input';
    eventIdInput.type = 'text';
    eventIdInput.required = true;
    eventIdInput.maxLength = 128;

    const versionInput = element('input');
    versionInput.id = 'event-version-input';
    versionInput.type = 'number';
    versionInput.required = true;
    versionInput.min = '1';
    versionInput.step = '1';

    const statusSelect = element('select');
    statusSelect.id = 'event-status-select';
    statusSelect.append(
      new Option('Duyệt điểm (approved)', 'approved'),
      new Option('Hủy / Từ chối đơn (rejected)', 'rejected'),
      new Option('Hoàn dòng đơn (returned)', 'returned'),
    );

    const noteInput = element('textarea');
    noteInput.id = 'event-note-input';
    noteInput.rows = 2;
    noteInput.required = true;
    noteInput.maxLength = 500;
    noteInput.placeholder = 'Nêu căn cứ đối soát sự kiện đối tác để lưu nhật ký truy vết';

    const defaultPreset =
      mockFeed.suggestedEvents.find((s) =>
        order.status === 'approved' ? s.status === 'returned' : s.status === 'approved',
      ) || mockFeed.suggestedEvents[0];

    function applyPreset(preset) {
      eventIdInput.value = preset.eventId;
      versionInput.value = String(preset.version);
      statusSelect.value = preset.status;
      if (!noteInput.value.trim()) {
        noteInput.value = `Đối soát sự kiện mock: ${preset.reason}`;
      }
    }
    if (defaultPreset) applyPreset(defaultPreset);

    for (const preset of mockFeed.suggestedEvents) {
      const btn = element('button', preset.label, 'small');
      btn.type = 'button';
      btn.addEventListener('click', () => applyPreset(preset));
      presetBar.append(btn);
    }
    mockBox.append(presetBar);

    const grid = element('div', undefined, 'field-grid');
    const lblEvent = element('label', 'Mã sự kiện nguồn (eventId)');
    lblEvent.htmlFor = 'event-id-input';
    lblEvent.append(eventIdInput);
    const lblVer = element('label', 'Phiên bản nguồn (sourceVersion)');
    lblVer.htmlFor = 'event-version-input';
    lblVer.append(versionInput);
    grid.append(lblEvent, lblVer);

    const lblStatus = element('label', 'Trạng thái sự kiện đối tác');
    lblStatus.htmlFor = 'event-status-select';
    lblStatus.append(statusSelect);

    const lblNote = element('label', 'Ghi chú nhật ký đối soát');
    lblNote.htmlFor = 'event-note-input';
    lblNote.append(noteInput);

    const btnRow = element('div', undefined, 'actions');
    const submitBtn = element('button', 'Áp dụng sự kiện đối soát', 'primary');
    submitBtn.type = 'submit';
    btnRow.append(submitBtn);

    if (lastAppliedOrderEvent && lastAppliedOrderEvent.orderId === order.id) {
      const replayBtn = element('button', 'Gửi lại sự kiện vừa áp dụng');
      replayBtn.id = 'replay-order-event';
      replayBtn.type = 'button';
      replayBtn.addEventListener('click', () =>
        run(async () => {
          const response = await api(`${base}/orders/${order.id}/events`, {
            method: 'POST',
            body: lastAppliedOrderEvent.payload,
          });
          const result = await response.json();
          await refreshCurrentViews({ orderId: order.id });
          return result.replayed
            ? 'Đã gửi lại sự kiện đối soát (duplicate): giữ nguyên một bút toán duy nhất trong Ví điểm.'
            : `Đã xử lý sự kiện đối soát (${result.outcome}).`;
        }),
      );
      btnRow.append(replayBtn);
    }

    form.append(grid, lblStatus, lblNote, btnRow);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!noteInput.value.trim()) {
        noteInput.value = '';
        noteInput.reportValidity();
        return;
      }
      const payload = {
        eventId: eventIdInput.value.trim(),
        version: Number(versionInput.value),
        status: statusSelect.value,
        note: noteInput.value.trim(),
      };
      run(async () => {
        const response = await api(`${base}/orders/${order.id}/events`, {
          method: 'POST',
          body: payload,
        });
        const result = await response.json();
        lastAppliedOrderEvent = { orderId: order.id, payload };
        await refreshCurrentViews({ orderId: order.id });
        if (result.replayed) {
          return 'Sự kiện trùng mã đã được phát lại an toàn — giữ nguyên một bút toán duy nhất.';
        }
        if (result.outcome === 'stale') {
          return 'Sự kiện có phiên bản nguồn cũ (stale): đã ghi nhận lịch sử sự kiện và giữ nguyên trạng thái mới hơn.';
        }
        if (result.outcome === 'ignored') {
          return 'Sự kiện không làm thay đổi trạng thái hiện hành (ignored).';
        }
        return `Đã áp dụng sự kiện đối soát (${result.order.status}) và đồng bộ Ví điểm của chủ đơn.`;
      });
    });
    mockBox.append(form);
  }
  orderDetailPanel.append(mockBox);

  // Recorded Partner Events
  const eventsBox = element('div', undefined, 'sub-box');
  eventsBox.append(element('h3', `Sự kiện đối tác đã nhận (${events.length})`));
  if (!events.length) {
    eventsBox.append(element('p', 'Chưa có sự kiện đối soát nào được gửi cho dòng đơn này.', 'byline'));
  } else {
    for (const evt of events) {
      const row = element('div', undefined, 'sub-item');
      const line = element('p');
      line.append(
        element('strong', `${evt.status} · v${evt.sourceVersion}`),
        ' · Mã sự kiện: ',
        element('code', evt.sourceEventId),
        ' · ',
        timeNode(evt.receivedAt),
      );
      row.append(line, element('p', evt.reason, 'byline'));
      eventsBox.append(row);
    }
  }
  orderDetailPanel.append(eventsBox);

  // Ledger Entries
  const ledgerBox = element('div', undefined, 'sub-box');
  ledgerBox.append(element('h3', `Bút toán Ví điểm của dòng đơn (${ledgerEntries.length})`));
  if (!ledgerEntries.length) {
    ledgerBox.append(element('p', 'Chưa phát sinh bút toán Ví điểm.', 'byline'));
  } else {
    for (const entry of ledgerEntries) {
      const row = element('div', undefined, 'sub-item');
      const bucketLabel = entry.balance === 'pending' ? 'chờ duyệt' : 'khả dụng';
      const headLine = element('p');
      headLine.append(
        element('strong', `${formatPoints(entry.points)} ${bucketLabel}`),
        ' · ',
        element('code', entry.id),
        ' · ',
        timeNode(entry.createdAt),
      );
      row.append(headLine);
      if (entry.reason) row.append(element('p', entry.reason, 'byline'));
      ledgerBox.append(row);
    }
  }
  orderDetailPanel.append(ledgerBox);

  // Order Audit Logs
  if (auditLogs.length) {
    const logsBox = element('div', undefined, 'sub-box');
    logsBox.append(element('h3', `Lịch sử thao tác nhân sự (${auditLogs.length})`));
    logsBox.append(...auditLogs.map((log) => renderAuditLogEntry(log, { compact: true })));
    orderDetailPanel.append(logsBox);
  }
}

function renderComplaintCard(complaint) {
  const card = element('article', undefined, 'record-card');
  card.dataset.complaintId = complaint.id;
  card.dataset.complaintCode = complaint.code;
  if (complaint.id === selectedComplaintId) card.dataset.selected = 'true';

  const head = element('div', undefined, 'card-head');
  const titleWrap = element('div');
  const subjectText =
    complaint.kind === 'gift'
      ? `Quà đổi · ${complaint.giftTitle}`
      : `${complaint.marketplaceName} · Đơn ${complaint.orderNumber}`;
  titleWrap.append(element('h3', `${complaint.code} · ${subjectText}`));
  const byline = element(
    'p',
    `Chủ hồ sơ: ${complaint.owner.displayName} (${complaint.owner.subject}) · Minh chứng: ${complaint.evidenceCount} tệp`,
    'byline',
  );
  titleWrap.append(byline);
  head.append(titleWrap, complaintBadge(complaint));
  card.append(head);

  if (complaint.kind === 'order') {
    card.append(
      element(
        'p',
        `Ngày đặt hàng: ${complaint.orderedOn} · ${complaint.matched ? 'Đã khớp lượt nhấp' : 'Chưa khớp lượt nhấp'}`,
        'byline',
      ),
    );
  }
  if (complaint.decision?.adjustment) {
    card.append(
      element(
        'p',
        `Bút toán điều chỉnh: +${complaint.decision.adjustment.points} điểm khả dụng`,
        'byline',
      ),
    );
  }

  const actions = element('div', undefined, 'actions');
  const openBtn = element('button', 'Xem & xử lý', 'small primary');
  openBtn.type = 'button';
  openBtn.addEventListener('click', () => run(() => selectComplaint(complaint.id)));
  actions.append(openBtn);
  card.append(actions);
  return card;
}

function renderComplaintDetail(data) {
  revokeAllObjectUrls();
  const { complaint, relatedOrders, mockPartnerReport, auditLogs } = data;
  complaintDetailPanel.replaceChildren();

  const head = element('div', undefined, 'card-head');
  head.append(
    element(
      'h2',
      complaint.kind === 'gift'
        ? `${complaint.code} · Quà ${complaint.giftTitle}`
        : `${complaint.code} · ${complaint.marketplaceName} · ${complaint.orderNumber}`,
    ),
    complaintBadge(complaint),
  );
  complaintDetailPanel.append(head);

  const info = element('div', undefined, 'callout');
  const w = complaint.owner.wallet;
  info.append(
    element(
      'p',
      `Chủ hồ sơ: ${complaint.owner.displayName} (${complaint.owner.subject}) — Ví điểm hiện tại: ${w.available} khả dụng · ${w.pending} chờ duyệt`,
    ),
  );
  if (complaint.kind === 'order') {
    info.append(
      element(
        'p',
        `Sàn: ${complaint.marketplaceName} · Mã đơn: ${complaint.orderNumber} · Ngày đặt: ${complaint.orderedOn} · ${
          complaint.matched ? 'Đã khớp lượt nhấp trong Ví điểm' : 'Chưa khớp lượt nhấp'
        }`,
        'byline',
      ),
    );
  } else {
    info.append(
      element(
        'p',
        `Quà đã đổi: ${complaint.giftTitle} (${complaint.giftPointsCost} điểm gốc)`,
        'byline',
      ),
    );
  }
  complaintDetailPanel.append(info);

  // Mock Partner Inspection & Related Orders
  if (mockPartnerReport) {
    const partnerBox = element('div', undefined, 'sub-box');
    partnerBox.append(element('h3', 'Đối chiếu sự kiện đối tác mock'));
    partnerBox.append(element('p', mockPartnerReport.partnerSummary, 'byline'));
    if (relatedOrders.length) {
      const linkActions = element('div', undefined, 'actions');
      for (const rel of relatedOrders) {
        const btn = element(
          'button',
          `Mở dòng đơn #${rel.sourceLineId} (${rel.matched ? rel.status : 'chưa khớp'})`,
          'small',
        );
        btn.type = 'button';
        btn.addEventListener('click', () =>
          run(async () => {
            activateTab('orders');
            await selectOrder(rel.id);
          }),
        );
        linkActions.append(btn);
      }
      partnerBox.append(linkActions);
    }
    complaintDetailPanel.append(partnerBox);
  }

  // Decision Summary (if resolved)
  if (complaint.decision) {
    const decBox = element('div', undefined, 'callout');
    decBox.append(
      element(
        'h3',
        complaint.decision.outcome === 'approved' ? 'Kết luận: Chấp nhận khiếu nại' : 'Kết luận: Từ chối khiếu nại',
      ),
      element('p', complaint.decision.message, 'content'),
    );
    if (complaint.decision.adjustment) {
      const adjP = element('p');
      adjP.append(
        element('strong', `Bút toán điều chỉnh: +${complaint.decision.adjustment.points} điểm khả dụng`),
        ' · Mã bút toán: ',
        element('code', complaint.decision.adjustment.id),
      );
      decBox.append(adjP);
    }
    if (complaint.decision.decidedByName && complaint.decision.decidedAt) {
      const byP = element('p', `Người kết luận: ${complaint.decision.decidedByName} · `, 'byline');
      byP.append(timeNode(complaint.decision.decidedAt));
      decBox.append(byP);
    }

    const replayPayload =
      lastComplaintDecision && lastComplaintDecision.complaintId === complaint.id
        ? lastComplaintDecision.payload
        : {
            requestId: complaint.decision.requestId ?? undefined,
            outcome: complaint.decision.outcome,
            ...(complaint.decision.adjustment
              ? { adjustmentPoints: complaint.decision.adjustment.points }
              : {}),
            note: complaint.decision.note || complaint.decision.message,
          };

    const replayBtn = element('button', 'Gửi lại tác vụ điều chỉnh vừa thực hiện', 'small');
    replayBtn.id = 'replay-complaint-decision';
    replayBtn.type = 'button';
    replayBtn.addEventListener('click', () =>
      run(async () => {
        const response = await api(`${base}/complaints/${complaint.id}/decide`, {
          method: 'POST',
          body: replayPayload,
        });
        const result = await response.json();
        await refreshCurrentViews({ complaintId: complaint.id });
        const adj = result.complaint.decision?.adjustment;
        return adj
          ? `Đã gửi lại tác vụ điều chỉnh (replayed): giữ đúng một bút toán duy nhất (${adj.id} · +${adj.points} điểm khả dụng).`
          : 'Đã gửi lại quyết định hồ sơ (replayed): không phát sinh bút toán trùng.';
      }),
    );
    decBox.append(replayBtn);
    complaintDetailPanel.append(decBox);
  }

  // Private Evidence List & Preview
  const evBox = element('div', undefined, 'sub-box');
  evBox.append(element('h3', `Minh chứng riêng tư (${complaint.evidence.length})`));
  for (const item of complaint.evidence) {
    const row = element('div', undefined, 'sub-item');
    const rowHead = element('div', undefined, 'card-head');
    const titleLine = element('p');
    titleLine.append(
      element('strong', item.fileName),
      ` (${item.contentType}) · `,
      timeNode(item.createdAt),
    );
    const btnGroup = element('div', undefined, 'actions');
    const previewContainer = element('div', undefined, 'evidence-preview');
    previewContainer.hidden = true;

    const viewBtn = element('button', 'Xem minh chứng', 'small');
    viewBtn.type = 'button';
    viewBtn.addEventListener('click', () =>
      run(async () => {
        const response = await api(item.downloadPath);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        objectUrls.add(url);
        previewContainer.replaceChildren();
        if (item.contentType.startsWith('video/')) {
          const video = element('video');
          video.controls = true;
          video.src = url;
          previewContainer.append(video);
        } else {
          const img = element('img');
          img.alt = `Minh chứng ${item.fileName} của hồ sơ ${complaint.code}`;
          img.src = url;
          previewContainer.append(img);
        }
        previewContainer.hidden = false;
      }),
    );

    const dlBtn = element('button', 'Tải tệp', 'small');
    dlBtn.type = 'button';
    dlBtn.addEventListener('click', () =>
      run(async () => {
        const response = await api(item.downloadPath);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const anchor = element('a');
        anchor.href = url;
        anchor.download = item.fileName;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }),
    );

    btnGroup.append(viewBtn, dlBtn);
    rowHead.append(titleLine, btnGroup);
    row.append(rowHead, previewContainer);
    evBox.append(row);
  }
  complaintDetailPanel.append(evBox);

  // Status Timeline
  const histBox = element('div', undefined, 'sub-box');
  histBox.append(element('h3', 'Lịch sử trạng thái & phản hồi'));
  for (const step of complaint.history) {
    const row = element('div', undefined, 'sub-item');
    const meta = complaintStatusMeta[step.status] ?? { label: step.status };
    const headP = element('p');
    headP.append(
      element('strong', meta.label),
      step.actorName ? ` · ${step.actorName} · ` : ' · ',
      timeNode(step.at),
    );
    row.append(headP);
    if (step.note) {
      row.append(element('p', `Phản hồi hỗ trợ: ${step.note}`, 'content'));
    }
    histBox.append(row);
  }
  complaintDetailPanel.append(histBox);

  // Action Forms when Complaint is Still Open
  if (!complaint.decision) {
    const respondBox = element('div', undefined, 'sub-box');
    respondBox.append(element('h3', 'Phản hồi hoặc yêu cầu bổ sung minh chứng'));
    const respondForm = element('form');
    respondForm.id = 'complaint-respond-form';

    const actionSelect = element('select');
    actionSelect.id = 'respond-action-select';
    actionSelect.append(
      new Option('Chuyển sang Đang kiểm tra (under_review)', 'under_review'),
      new Option('Yêu cầu bổ sung minh chứng (evidence_requested)', 'evidence_requested'),
    );
    let respondDraftReqId = newRequestId();

    const respondNote = element('textarea');
    respondNote.id = 'respond-note-input';
    respondNote.rows = 2;
    respondNote.required = true;
    respondNote.maxLength = 500;
    respondNote.placeholder = 'Nhập hướng dẫn hoặc thông tin phản hồi hiển thị trong ứng dụng của chủ hồ sơ';
    actionSelect.addEventListener('change', () => {
      respondDraftReqId = newRequestId();
    });
    respondNote.addEventListener('input', () => {
      respondDraftReqId = newRequestId();
    });

    const lblAct = element('label', 'Bước phản hồi');
    lblAct.htmlFor = 'respond-action-select';
    lblAct.append(actionSelect);

    const lblRespNote = element('label', 'Nội dung phản hồi cho chủ hồ sơ');
    lblRespNote.htmlFor = 'respond-note-input';
    lblRespNote.append(respondNote);

    const respActions = element('div', undefined, 'actions');
    const sendRespBtn = element('button', 'Gửi phản hồi', 'primary');
    sendRespBtn.type = 'submit';
    respActions.append(sendRespBtn);

    if (lastComplaintResponse && lastComplaintResponse.complaintId === complaint.id) {
      const replayRespBtn = element('button', 'Gửi lại phản hồi vừa lưu', 'small');
      replayRespBtn.id = 'replay-complaint-response';
      replayRespBtn.type = 'button';
      replayRespBtn.addEventListener('click', () =>
        run(async () => {
          const response = await api(`${base}/complaints/${complaint.id}/respond`, {
            method: 'POST',
            body: lastComplaintResponse.payload,
          });
          const result = await response.json();
          await refreshCurrentViews({ complaintId: complaint.id });
          return result.replayed
            ? 'Đã gửi lại yêu cầu phản hồi (replayed): không ghi trùng lịch sử trạng thái.'
            : 'Đã cập nhật phản hồi hồ sơ.';
        }),
      );
      respActions.append(replayRespBtn);
    }

    respondForm.append(lblAct, lblRespNote, respActions);
    respondForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!respondNote.value.trim()) {
        respondNote.value = '';
        respondNote.reportValidity();
        return;
      }
      const payload = {
        requestId: respondDraftReqId,
        action: actionSelect.value,
        note: respondNote.value.trim(),
      };
      run(async () => {
        await api(`${base}/complaints/${complaint.id}/respond`, {
          method: 'POST',
          body: payload,
        });
        lastComplaintResponse = { complaintId: complaint.id, payload };
        await refreshCurrentViews({ complaintId: complaint.id });
        return 'Đã lưu phản hồi và đồng bộ trạng thái sang ứng dụng của chủ hồ sơ.';
      });
    });
    respondBox.append(respondForm);
    complaintDetailPanel.append(respondBox);

    // Final Decision Form
    const decideBox = element('div', undefined, 'sub-box');
    decideBox.append(element('h3', 'Kết luận duyệt / từ chối hồ sơ'));
    if (complaint.status === 'evidence_requested') {
      decideBox.append(
        element(
          'p',
          'Hồ sơ đang chờ chủ hồ sơ bổ sung minh chứng. Sau khi nhận minh chứng bổ sung, bạn có thể lưu kết luận tại đây.',
          'byline',
        ),
      );
    } else {
      const decideForm = element('form');
      decideForm.id = 'complaint-decide-form';
      let decideDraftReqId = newRequestId();

      const outcomeSelect = element('select');
      outcomeSelect.id = 'decide-outcome-select';
      outcomeSelect.append(
        new Option('Chấp nhận khiếu nại (approved)', 'approved'),
        new Option('Từ chối khiếu nại (rejected)', 'rejected'),
      );

      const pointsWrap = element('div');
      const pointsInput = element('input');
      pointsInput.id = 'decide-points-input';
      pointsInput.type = 'number';
      pointsInput.min = '1';
      pointsInput.max = '100000';
      pointsInput.step = '1';
      pointsInput.value = '120';

      const canCustomizeOrderPoints = complaint.kind === 'order' && !complaint.matched;
      if (canCustomizeOrderPoints) {
        const lblPts = element('label', 'Số điểm khả dụng bù trừ');
        lblPts.htmlFor = 'decide-points-input';
        lblPts.append(pointsInput);
        pointsWrap.append(lblPts);
      } else if (complaint.kind === 'gift') {
        pointsWrap.append(
          element(
            'p',
            `Khi chấp nhận khiếu nại quà, hệ thống tự động hoàn đúng +${complaint.giftPointsCost} điểm khả dụng (tối đa 1 bút toán duy nhất cho mỗi quà).`,
            'byline',
          ),
        );
      } else {
        pointsWrap.append(
          element(
            'p',
            'Đơn đã khớp lượt nhấp trong hệ thống: điểm thưởng được hạch toán qua sự kiện đối soát dòng đơn, không cộng trùng bút toán khiếu nại.',
            'byline',
          ),
        );
      }

      function syncOutcomeFields() {
        pointsWrap.hidden = outcomeSelect.value !== 'approved';
        decideDraftReqId = newRequestId();
      }
      outcomeSelect.addEventListener('change', syncOutcomeFields);
      pointsInput.addEventListener('input', () => {
        decideDraftReqId = newRequestId();
      });

      const decideNote = element('textarea');
      decideNote.id = 'decide-note-input';
      decideNote.rows = 2;
      decideNote.required = true;
      decideNote.maxLength = 500;
      decideNote.placeholder = 'Nêu rõ căn cứ duyệt bù điểm hoặc lý do từ chối khiếu nại';
      decideNote.addEventListener('input', () => {
        decideDraftReqId = newRequestId();
      });

      const lblOutcome = element('label', 'Kết luận');
      lblOutcome.htmlFor = 'decide-outcome-select';
      lblOutcome.append(outcomeSelect);

      const lblDecNote = element('label', 'Lý do & phản hồi kết luận');
      lblDecNote.htmlFor = 'decide-note-input';
      lblDecNote.append(decideNote);

      const submitDecBtn = element('button', 'Lưu kết luận hồ sơ', 'primary');
      submitDecBtn.type = 'submit';

      decideForm.append(lblOutcome, pointsWrap, lblDecNote, submitDecBtn);
      decideForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!decideNote.value.trim()) {
          decideNote.value = '';
          decideNote.reportValidity();
          return;
        }
        const payload = {
          requestId: decideDraftReqId,
          outcome: outcomeSelect.value,
          ...(outcomeSelect.value === 'approved' && canCustomizeOrderPoints
            ? { adjustmentPoints: Number(pointsInput.value) }
            : {}),
          note: decideNote.value.trim(),
        };
        run(async () => {
          const response = await api(`${base}/complaints/${complaint.id}/decide`, {
            method: 'POST',
            body: payload,
          });
          const result = await response.json();
          lastComplaintDecision = { complaintId: complaint.id, payload };
          await refreshCurrentViews({ complaintId: complaint.id });
          const adj = result.complaint.decision?.adjustment;
          return adj
            ? `Đã duyệt hồ sơ ${complaint.code} và ghi bút toán +${adj.points} điểm khả dụng cho chủ hồ sơ.`
            : `Đã lưu kết luận hồ sơ ${complaint.code}.`;
        });
      });
      decideBox.append(decideForm);
    }
    complaintDetailPanel.append(decideBox);
  }

  // Case Audit Logs
  if (auditLogs.length) {
    const logsBox = element('div', undefined, 'sub-box');
    logsBox.append(element('h3', `Lịch sử quyết định của hồ sơ (${auditLogs.length})`));
    logsBox.append(...auditLogs.map((log) => renderAuditLogEntry(log, { compact: true })));
    complaintDetailPanel.append(logsBox);
  }
}

function renderAuditLogEntry(log, { compact = false } = {}) {
  const item = element('article', undefined, 'log-entry');
  item.dataset.logId = String(log.id);

  const head = element('div', undefined, 'card-head');
  const title = element('strong', `${auditActionLabels[log.action] ?? log.action} · ${log.targetCode}`);
  const deltaBadge =
    log.pointsDelta > 0
      ? badgeNode(`${formatPoints(log.pointsDelta)} khả dụng`, 'badge-approved')
      : log.pointsDelta < 0
        ? badgeNode(`${formatPoints(log.pointsDelta)} khả dụng`, 'badge-rejected')
        : badgeNode(`Kết quả: ${log.outcome}`, 'badge-neutral');
  head.append(title, deltaBadge);
  item.append(head);

  const byline = element(
    'p',
    `Nhân sự: ${log.actorName} (${log.actorRole}) · Chủ hồ sơ: ${log.ownerName ?? '—'} · `,
    'byline',
  );
  byline.append(timeNode(log.recordedAt));
  item.append(byline);

  if (log.sourceEventId || log.ledgerEntryId) {
    const trace = element('p', undefined, 'byline');
    if (log.sourceEventId) {
      trace.append('Sự kiện nguồn: ', element('code', `${log.sourceEventId} (v${log.sourceVersion})`), ' ');
    }
    if (log.ledgerEntryId) {
      trace.append('Bút toán: ', element('code', log.ledgerEntryId));
    }
    item.append(trace);
  }

  item.append(element('p', log.note, 'content'));

  if (!compact && (log.orderLineId || log.complaintId)) {
    const navRow = element('div', undefined, 'actions');
    if (log.orderLineId) {
      const btn = element('button', 'Mở dòng đơn', 'small');
      btn.type = 'button';
      btn.addEventListener('click', () =>
        run(async () => {
          activateTab('orders');
          await selectOrder(log.orderLineId);
        }),
      );
      navRow.append(btn);
    }
    if (log.complaintId) {
      const btn = element('button', 'Mở hồ sơ khiếu nại', 'small');
      btn.type = 'button';
      btn.addEventListener('click', () =>
        run(async () => {
          activateTab('complaints');
          await selectComplaint(log.complaintId);
        }),
      );
      navRow.append(btn);
    }
    item.append(navRow);
  }
  return item;
}

async function fetchOrdersList() {
  const params = new URLSearchParams();
  if (orderSearch.value.trim()) params.set('q', orderSearch.value.trim());
  if (orderMarketplace.value !== 'all') params.set('marketplaceId', orderMarketplace.value);
  if (orderStatus.value !== 'all') params.set('status', orderStatus.value);
  const qs = params.toString();
  const response = await api(`${base}/orders${qs ? `?${qs}` : ''}`);
  const { orders } = await response.json();
  ordersCount.textContent = `${orders.length} dòng đơn`;
  ordersList.replaceChildren(
    ...(orders.length
      ? orders.map(renderOrderCard)
      : [element('p', 'Không có dòng đơn nào khớp điều kiện lọc.', 'byline')]),
  );
  return orders;
}

async function fetchComplaintsList() {
  const params = new URLSearchParams();
  if (complaintSearch.value.trim()) params.set('q', complaintSearch.value.trim());
  if (complaintKind.value !== 'all') params.set('kind', complaintKind.value);
  if (complaintMarketplace.value !== 'all') params.set('marketplaceId', complaintMarketplace.value);
  if (complaintStatus.value !== 'all') params.set('status', complaintStatus.value);
  const qs = params.toString();
  const response = await api(`${base}/complaints${qs ? `?${qs}` : ''}`);
  const { complaints } = await response.json();
  complaintsCount.textContent = `${complaints.length} hồ sơ`;
  complaintsList.replaceChildren(
    ...(complaints.length
      ? complaints.map(renderComplaintCard)
      : [element('p', 'Không có hồ sơ khiếu nại nào khớp điều kiện lọc.', 'byline')]),
  );
  return complaints;
}

async function fetchHistoryList() {
  const params = new URLSearchParams();
  if (historySearch.value.trim()) params.set('q', historySearch.value.trim());
  if (historyKind.value !== 'all') params.set('targetKind', historyKind.value);
  const qs = params.toString();
  const response = await api(`${base}/history${qs ? `?${qs}` : ''}`);
  const { logs } = await response.json();
  historyList.replaceChildren(
    ...(logs.length
      ? logs.map((log) => renderAuditLogEntry(log))
      : [element('p', 'Chưa có nhật ký quyết định nào khớp bộ lọc.', 'byline')]),
  );
  return logs;
}

async function selectOrder(orderId) {
  selectedOrderId = orderId;
  for (const card of ordersList.querySelectorAll('.record-card')) {
    if (card.dataset.orderId === orderId) card.dataset.selected = 'true';
    else delete card.dataset.selected;
  }
  const response = await api(`${base}/orders/${orderId}`);
  const data = await response.json();
  renderOrderDetail(data);
}

async function selectComplaint(complaintId) {
  selectedComplaintId = complaintId;
  for (const card of complaintsList.querySelectorAll('.record-card')) {
    if (card.dataset.complaintId === complaintId) card.dataset.selected = 'true';
    else delete card.dataset.selected;
  }
  const response = await api(`${base}/complaints/${complaintId}`);
  const data = await response.json();
  renderComplaintDetail(data);
}

async function refreshCurrentViews({ orderId, complaintId } = {}) {
  const [orders, complaints] = await Promise.all([
    fetchOrdersList(),
    fetchComplaintsList(),
    fetchHistoryList(),
  ]);
  const targetOrder = orderId ?? selectedOrderId ?? orders[0]?.id ?? null;
  if (targetOrder && orders.some((o) => o.id === targetOrder)) {
    await selectOrder(targetOrder);
  }
  const targetComplaint = complaintId ?? selectedComplaintId ?? complaints[0]?.id ?? null;
  if (targetComplaint && complaints.some((c) => c.id === targetComplaint)) {
    await selectComplaint(targetComplaint);
  }
  toolbar.hidden = false;
  workspace.hidden = false;
}

for (const button of signIn.querySelectorAll('button')) {
  button.addEventListener('click', () =>
    run(async () => {
      const response = await api('/auth/session', {
        method: 'POST',
        body: { credential: button.value },
      });
      const session = await response.json();
      token = session.token;
      accountName.textContent = `${session.account.displayName} (${session.account.role})`;
      accountNode.hidden = false;
      signIn.hidden = true;
      await refreshCurrentViews();
    }),
  );
}

signOut.addEventListener('click', () =>
  run(async () => {
    await api('/auth/session', { method: 'DELETE' });
    clearSession();
  }),
);

refreshBtn.addEventListener('click', () => run(() => refreshCurrentViews()));

orderFilterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    const orders = await fetchOrdersList();
    if (orders.length && (!selectedOrderId || !orders.some((o) => o.id === selectedOrderId))) {
      await selectOrder(orders[0].id);
    }
  });
});

resetOrderFilterBtn.addEventListener('click', () => {
  orderSearch.value = '';
  orderMarketplace.value = 'all';
  orderStatus.value = 'all';
  run(() => fetchOrdersList());
});

complaintFilterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    const complaints = await fetchComplaintsList();
    if (
      complaints.length
      && (!selectedComplaintId || !complaints.some((c) => c.id === selectedComplaintId))
    ) {
      await selectComplaint(complaints[0].id);
    }
  });
});

resetComplaintFilterBtn.addEventListener('click', () => {
  complaintSearch.value = '';
  complaintKind.value = 'all';
  complaintMarketplace.value = 'all';
  complaintStatus.value = 'all';
  run(() => fetchComplaintsList());
});

historyFilterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  run(() => fetchHistoryList());
});
