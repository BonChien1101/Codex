'use strict';

const base = '/admin/rewards';
const signIn = document.querySelector('#sign-in');
const signOut = document.querySelector('#sign-out');
const accountNode = document.querySelector('#account');
const accountNameNode = document.querySelector('#account-name');
const statusNode = document.querySelector('#status');
const toolbar = document.querySelector('#toolbar');
const refreshBtn = document.querySelector('#refresh');
const workspace = document.querySelector('#workspace');

const serverTimeNode = document.querySelector('#server-time');
const kpiItems = document.querySelector('#kpi-items');
const kpiActive = document.querySelector('#kpi-active');
const kpiTotalStock = document.querySelector('#kpi-total-stock');
const kpiReservedStock = document.querySelector('#kpi-reserved-stock');
const kpiAvailableStock = document.querySelector('#kpi-available-stock');
const kpiIssued = document.querySelector('#kpi-issued');

const formHeading = document.querySelector('#form-heading');
const cancelEditBtn = document.querySelector('#cancel-edit');
const rewardForm = document.querySelector('#reward-form');
const fieldKind = document.querySelector('#field-kind');
const fieldId = document.querySelector('#field-id');
const fieldTitle = document.querySelector('#field-title');
const fieldPointsCost = document.querySelector('#field-points-cost');
const fieldTotalStock = document.querySelector('#field-total-stock');
const stockPreview = document.querySelector('#stock-preview');
const fieldExpiresAt = document.querySelector('#field-expires-at');
const fieldTerms = document.querySelector('#field-terms');
const fieldHidden = document.querySelector('#field-hidden');
const fieldNote = document.querySelector('#field-note');
const submitRewardBtn = document.querySelector('#submit-reward');

const itemFilterForm = document.querySelector('#item-filter-form');
const filterQ = document.querySelector('#filter-q');
const filterKind = document.querySelector('#filter-kind');
const filterStatus = document.querySelector('#filter-status');
const resetItemFilterBtn = document.querySelector('#reset-item-filter');
const itemsCountNode = document.querySelector('#items-count');
const itemsListNode = document.querySelector('#items-list');

const redemptionFilterForm = document.querySelector('#redemption-filter-form');
const redemptionQ = document.querySelector('#redemption-q');
const redemptionRewardSelect = document.querySelector('#redemption-reward');
const redemptionStatusSelect = document.querySelector('#redemption-status');
const resetRedemptionFilterBtn = document.querySelector('#reset-redemption-filter');
const redemptionsCountNode = document.querySelector('#redemptions-count');
const redemptionsListNode = document.querySelector('#redemptions-list');

const historyFilterForm = document.querySelector('#history-filter-form');
const historyQ = document.querySelector('#history-q');
const historyRewardSelect = document.querySelector('#history-reward');
const resetHistoryFilterBtn = document.querySelector('#reset-history-filter');
const historyCountNode = document.querySelector('#history-count');
const historyListNode = document.querySelector('#history-list');

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'medium',
});
const numberFormatter = new Intl.NumberFormat('vi-VN');

const kindLabels = {
  voucher: 'Voucher',
  phone_card: 'Thẻ điện thoại',
  physical: 'Quà vật lý',
};

const statusLabels = {
  active: 'Đang mở đổi',
  out_of_stock: 'Hết tồn có thể đổi',
  expired: 'Đã hết hạn',
  hidden: 'Đang tạm ẩn',
};

const redemptionStatusLabels = {
  pending: 'Đang xử lý · giữ 1 suất',
  unknown: 'Chưa rõ kết quả · giữ 1 suất',
  issued: 'Đã cấp quà',
  failed: 'Thất bại cuối · đã nhả suất',
};

const actionLabels = {
  created: 'Tạo quà mới',
  updated: 'Cập nhật thông tin & tồn',
  stock_adjusted: 'Điều chỉnh tồn kho',
  hidden: 'Tạm ẩn quà',
  unhidden: 'Mở lại quà',
};

const fieldLabels = {
  kind: 'Loại quà',
  title: 'Tên quà',
  terms: 'Điều kiện áp dụng',
  pointsCost: 'Điểm cần đổi',
  totalStock: 'Tổng tồn kho',
  expiresAt: 'Hạn sử dụng',
  hidden: 'Trạng thái tạm ẩn',
};

let token = null;
let editingItem = null;
let cachedItems = [];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toLocalInputValue(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (!Number.isFinite(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function localInputToIsoWithOffset(localValue) {
  const trimmed = typeof localValue === 'string' ? localValue.trim() : '';
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) {
    throw new Error('Định dạng ngày giờ hạn sử dụng không hợp lệ.');
  }
  const [, y, m, d, hh, mm, ss = '00'] = match;
  const localDate = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss), 0);
  if (!Number.isFinite(localDate.getTime())) {
    throw new Error('Ngày giờ hạn sử dụng không hợp lệ.');
  }
  const offsetMin = -localDate.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const offsetStr = `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}${offsetStr}`;
}

function setStatus(message, isError = false) {
  statusNode.textContent = message ?? '';
  if (isError && message) {
    statusNode.setAttribute('data-error', 'true');
  } else {
    statusNode.removeAttribute('data-error');
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function apiRequest(path, { method = 'GET', data } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    headers,
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json')
    ? await response.json()
    : await response.text();
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && typeof payload.message === 'string'
      ? payload.message
      : `Yêu cầu thất bại (${response.status}).`;
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }
  return payload;
}

function updateStockPreview() {
  const reserved = editingItem ? editingItem.reservedStock : 0;
  const total = Number.parseInt(fieldTotalStock.value, 10);
  if (!Number.isInteger(total) || total < 0) {
    stockPreview.textContent = 'Nhập tổng tồn kho là số nguyên không âm.';
    stockPreview.setAttribute('data-invalid', 'true');
    return;
  }
  if (total < reserved) {
    stockPreview.textContent = `Không hợp lệ: Tổng tồn kho (${total}) nhỏ hơn Hàng đang giữ (${reserved} suất).`;
    stockPreview.setAttribute('data-invalid', 'true');
    return;
  }
  const redeemable = total - reserved;
  stockPreview.removeAttribute('data-invalid');
  stockPreview.textContent =
    `Hàng đang giữ: ${reserved} suất · Tồn có thể đổi trên cửa hàng sau lưu: ${redeemable} suất (Hàng đang giữ không tính vào tồn có thể đổi).`;
}

function defaultExpiryLocalValue() {
  const future = new Date(Date.now() + 90 * 24 * 3600 * 1000);
  future.setSeconds(0, 0);
  return toLocalInputValue(future.toISOString());
}

function resetEditorForm() {
  editingItem = null;
  formHeading.textContent = 'Thêm quà mới vào kho';
  cancelEditBtn.hidden = true;
  submitRewardBtn.textContent = 'Lưu quà mới';
  fieldKind.value = 'voucher';
  fieldKind.disabled = false;
  fieldId.value = '';
  fieldId.disabled = false;
  fieldTitle.value = '';
  fieldPointsCost.value = '60';
  fieldTotalStock.value = '5';
  fieldTotalStock.min = '0';
  fieldExpiresAt.value = defaultExpiryLocalValue();
  fieldTerms.value = '';
  fieldHidden.checked = false;
  fieldNote.value = '';
  updateStockPreview();
}

function populateEditorForm(item) {
  editingItem = item;
  formHeading.textContent = `Cập nhật quà: ${item.title}`;
  cancelEditBtn.hidden = false;
  submitRewardBtn.textContent = 'Lưu cập nhật quà';
  fieldKind.value = item.kind;
  const hasRedemptions = (item.reservedStock + item.issuedCount + item.failedCount) > 0;
  fieldKind.disabled = hasRedemptions;
  fieldId.value = item.id;
  fieldId.disabled = true;
  fieldTitle.value = item.title;
  fieldPointsCost.value = String(item.pointsCost);
  fieldTotalStock.value = String(item.totalStock);
  fieldTotalStock.min = String(item.reservedStock);
  fieldExpiresAt.value = toLocalInputValue(item.expiresAt);
  fieldTerms.value = item.terms;
  fieldHidden.checked = Boolean(item.hidden);
  fieldNote.value = '';
  updateStockPreview();
  document.querySelector('#editor-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function syncRewardDropdowns(items) {
  for (const selectNode of [redemptionRewardSelect, historyRewardSelect]) {
    const previous = selectNode.value;
    selectNode.replaceChildren();
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = 'Tất cả quà';
    selectNode.append(allOpt);
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = `${item.title} (${item.id})`;
      selectNode.append(opt);
    }
    if ([...selectNode.options].some((opt) => opt.value === previous)) {
      selectNode.value = previous;
    }
  }
}

function renderSummary(data) {
  const { summary, now } = data;
  serverTimeNode.textContent = `Cập nhật lúc ${dateFormatter.format(new Date(now))}`;
  kpiItems.textContent = numberFormatter.format(summary.itemCount);
  kpiActive.textContent = `${numberFormatter.format(summary.publicActiveCount)} quà đang mở đổi`;
  kpiTotalStock.textContent = `${numberFormatter.format(summary.totalStock)} suất`;
  kpiReservedStock.textContent = `${numberFormatter.format(summary.reservedStock)} suất`;
  kpiAvailableStock.textContent = `${numberFormatter.format(summary.availableStock)} suất`;
  kpiIssued.textContent = `Đã cấp: ${numberFormatter.format(summary.issuedCount)} suất`;
}

function badgeClassForStatus(status) {
  switch (status) {
    case 'active':
      return 'badge badge-active';
    case 'out_of_stock':
      return 'badge badge-out';
    case 'expired':
      return 'badge badge-expired';
    default:
      return 'badge badge-hidden';
  }
}

function renderItems(items) {
  itemsCountNode.textContent = `${items.length} mặt hàng`;
  itemsListNode.replaceChildren();
  if (items.length === 0) {
    itemsListNode.append(el('p', 'byline', 'Không có quà nào khớp bộ lọc hiện tại.'));
    return;
  }

  for (const item of items) {
    const card = el('article', 'reward-card');
    card.dataset.rewardId = item.id;

    const head = el('div', 'card-head');
    const titleBox = el('div');
    const titleNode = el('h3', null, item.title);
    const codeLine = el('p', 'byline');
    codeLine.append('Mã: ', el('code', null, item.id), ` · ${numberFormatter.format(item.pointsCost)} điểm`);
    titleBox.append(titleNode, codeLine);

    const badges = el('div', 'badge-group');
    badges.append(
      el('span', 'badge badge-kind', kindLabels[item.kind] ?? item.kind),
      el('span', badgeClassForStatus(item.status), statusLabels[item.status] ?? item.status),
    );
    if (item.reservedStock > 0) {
      badges.append(el('span', 'badge badge-hold', `Đang giữ ${item.reservedStock} suất`));
    }
    head.append(titleBox, badges);

    const breakdown = el('div', 'stock-breakdown');
    const cells = [
      ['Tổng tồn chưa cấp', `${item.totalStock} suất`],
      ['Hàng đang giữ', `${item.reservedStock} suất`],
      ['Tồn có thể đổi', `${item.availableStock} suất`],
      ['Đã cấp / Đã hoàn', `${item.issuedCount} / ${item.failedCount}`],
    ];
    for (const [label, val] of cells) {
      const cell = el('div', 'stock-cell');
      cell.append(el('span', null, label), el('strong', null, val));
      breakdown.append(cell);
    }

    const storeBox = el('div', 'store-compare-box');
    const storePrefix = el('strong', null, 'Đối chiếu Cửa hàng đổi quà local (/rewards): ');
    let storeSummary;
    if (!item.storeView.visible) {
      storeSummary = 'Không hiển thị trên cửa hàng công khai (đang tạm ẩn).';
    } else if (item.storeView.redeemable) {
      storeSummary = `Đang hiển thị · ${numberFormatter.format(item.pointsCost)} điểm · Còn ${item.storeView.displayedStock} suất.`;
    } else {
      storeSummary = `Đang hiển thị · ${numberFormatter.format(item.pointsCost)} điểm · Còn ${item.storeView.displayedStock} suất (${item.storeView.unavailableReason})`;
    }
    storeBox.append(storePrefix, document.createTextNode(storeSummary));

    const termsP = el('p', 'content', `Điều kiện: ${item.terms}`);
    const expiryP = el(
      'p',
      'byline',
      `Hạn dùng: ${dateFormatter.format(new Date(item.expiresAt))} · Cập nhật: ${dateFormatter.format(new Date(item.updatedAt))}`,
    );

    const actions = el('div', 'actions');
    const editBtn = el('button', null, 'Chỉnh sửa thông tin & tồn');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => populateEditorForm(item));

    const filterRelBtn = el('button', null, 'Xem đơn đổi & nhật ký');
    filterRelBtn.type = 'button';
    filterRelBtn.addEventListener('click', async () => {
      redemptionRewardSelect.value = item.id;
      historyRewardSelect.value = item.id;
      await Promise.all([loadRedemptions(), loadHistory()]);
      redemptionsListNode.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    actions.append(editBtn, filterRelBtn);

    // Quick stock delta details
    const stockDetails = el('details', 'inline-details');
    stockDetails.append(el('summary', null, 'Điều chỉnh nhanh tồn kho (+/-)'));
    const stockForm = el('form', 'inline-action-form');
    const deltaLabel = el('label', 'delta-field', 'Số suất cộng / trừ');
    const deltaInput = document.createElement('input');
    deltaInput.type = 'number';
    deltaInput.required = true;
    deltaInput.step = '1';
    deltaInput.value = '2';
    deltaLabel.append(deltaInput);

    const stockNoteLabel = el('label', null, 'Lý do điều chỉnh tồn kho');
    const stockNoteInput = document.createElement('input');
    stockNoteInput.type = 'text';
    stockNoteInput.required = true;
    stockNoteInput.maxLength = 500;
    stockNoteInput.placeholder = 'Ví dụ: Nhập bổ sung đợt voucher tuần này';
    stockNoteLabel.append(stockNoteInput);

    const applyDeltaBtn = el('button', 'primary', 'Áp dụng tồn kho');
    applyDeltaBtn.type = 'submit';
    stockForm.append(deltaLabel, stockNoteLabel, applyDeltaBtn);
    stockForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const delta = Number.parseInt(deltaInput.value, 10);
      if (!Number.isInteger(delta) || delta === 0) {
        setStatus('Hãy nhập số suất cộng hoặc trừ khác 0.', true);
        return;
      }
      applyDeltaBtn.disabled = true;
      try {
        const res = await apiRequest(`${base}/items/${encodeURIComponent(item.id)}`, {
          method: 'PUT',
          data: {
            stockDelta: delta,
            note: stockNoteInput.value.trim(),
          },
        });
        setStatus(
          `Đã điều chỉnh tồn kho "${res.item.title}": Tổng tồn ${res.item.totalStock} · Đang giữ ${res.item.reservedStock} · Tồn có thể đổi ${res.item.availableStock}.`,
        );
        await reloadAll();
      } catch (err) {
        setStatus(err.message, true);
      } finally {
        applyDeltaBtn.disabled = false;
      }
    });
    stockDetails.append(stockForm);

    // Visibility toggle details
    const visDetails = el('details', 'inline-details');
    visDetails.append(
      el('summary', null, item.hidden ? 'Mở lại trên Cửa hàng đổi quà' : 'Tạm ẩn khỏi Cửa hàng đổi quà'),
    );
    const visForm = el('form', 'inline-action-form');
    const visNoteLabel = el('label', null, 'Lý do thay đổi hiển thị');
    const visNoteInput = document.createElement('input');
    visNoteInput.type = 'text';
    visNoteInput.required = true;
    visNoteInput.maxLength = 500;
    visNoteInput.placeholder = item.hidden
      ? 'Lý do mở lại quà trên cửa hàng'
      : 'Lý do tạm ẩn quà khỏi cửa hàng';
    visNoteLabel.append(visNoteInput);

    const visSubmitBtn = el(
      'button',
      item.hidden ? 'primary' : 'danger',
      item.hidden ? 'Xác nhận mở lại' : 'Xác nhận tạm ẩn',
    );
    visSubmitBtn.type = 'submit';
    visForm.append(visNoteLabel, visSubmitBtn);
    visForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      visSubmitBtn.disabled = true;
      try {
        await apiRequest(`${base}/items/${encodeURIComponent(item.id)}/visibility`, {
          method: 'POST',
          data: {
            hidden: !item.hidden,
            note: visNoteInput.value.trim(),
          },
        });
        setStatus(
          item.hidden
            ? `Đã mở lại "${item.title}" trên Cửa hàng đổi quà.`
            : `Đã tạm ẩn "${item.title}" khỏi Cửa hàng đổi quà.`,
        );
        await reloadAll();
      } catch (err) {
        setStatus(err.message, true);
      } finally {
        visSubmitBtn.disabled = false;
      }
    });
    visDetails.append(visForm);

    card.append(head, breakdown, storeBox, termsP, expiryP, actions, stockDetails, visDetails);
    itemsListNode.append(card);
  }
}

function renderRedemptions(redemptions) {
  redemptionsCountNode.textContent = `${redemptions.length} đơn đổi`;
  redemptionsListNode.replaceChildren();
  if (redemptions.length === 0) {
    redemptionsListNode.append(el('p', 'byline', 'Chưa có đơn đổi quà nào khớp bộ lọc.'));
    return;
  }

  for (const row of redemptions) {
    const card = el('article', 'redemption-card');
    const head = el('div', 'card-head');
    const titleBox = el('div');
    titleBox.append(
      el('h3', null, `${row.title} · ${row.ownerName}`),
      el(
        'p',
        'byline',
        `Mã quà: ${row.rewardId} · Xác nhận lúc ${dateFormatter.format(new Date(row.createdAt))}`,
      ),
    );

    const badges = el('div', 'badge-group');
    badges.append(
      el('span', 'badge badge-kind', kindLabels[row.kind] ?? row.kind),
      el(
        'span',
        row.isHoldingStock
          ? 'badge badge-hold'
          : row.status === 'issued'
            ? 'badge badge-active'
            : 'badge badge-hidden',
        redemptionStatusLabels[row.status] ?? row.status,
      ),
    );
    if (row.snapshotDiffers) {
      badges.append(el('span', 'badge badge-snapshot', 'Giữ nguyên mốc xác nhận'));
    }
    head.append(titleBox, badges);

    const compare = el('div', 'snapshot-compare');
    const lockedCol = el('div', 'snapshot-col');
    lockedCol.append(
      el('strong', null, 'Thông tin chốt trên Đơn đổi quà'),
      el('p', null, `Điểm chốt: ${numberFormatter.format(row.pointsCost)} điểm`),
      el('p', 'content', `Điều kiện chốt: ${row.terms}`),
      el('p', 'byline', `Hạn chốt: ${dateFormatter.format(new Date(row.expiresAt))}`),
    );

    const currentCol = el('div', 'snapshot-col');
    currentCol.append(
      el('strong', null, 'Cấu hình hiện tại trên Cửa hàng đổi quà'),
      el(
        'p',
        null,
        row.currentPointsCost !== null
          ? `Điểm hiện tại: ${numberFormatter.format(row.currentPointsCost)} điểm (${row.currentTitle})`
          : 'Quà không còn trong danh mục',
      ),
      el(
        'p',
        'content',
        row.currentTerms !== null ? `Điều kiện hiện tại: ${row.currentTerms}` : '',
      ),
      el(
        'p',
        'byline',
        row.currentExpiresAt
          ? `Hạn hiện tại: ${dateFormatter.format(new Date(row.currentExpiresAt))}`
          : '',
      ),
    );

    compare.append(lockedCol, currentCol);
    card.append(head, compare);
    redemptionsListNode.append(card);
  }
}

function renderHistory(logs) {
  historyCountNode.textContent = `${logs.length} bản ghi`;
  historyListNode.replaceChildren();
  if (logs.length === 0) {
    historyListNode.append(el('p', 'byline', 'Chưa có nhật ký thao tác kho quà nào.'));
    return;
  }

  for (const log of logs) {
    const entry = el('article', 'log-entry');
    const head = el('div', 'card-head');
    head.append(
      el('h3', null, `${actionLabels[log.action] ?? log.action} · ${log.rewardTitle}`),
      el('span', 'byline', dateFormatter.format(new Date(log.recordedAt))),
    );

    const actorLine = el(
      'p',
      'byline',
      `Người thao tác: ${log.actorName} (${log.actorRole}) · Mã quà: ${log.rewardId}`,
    );

    const pointsText = log.previousPointsCost !== null && log.previousPointsCost !== log.newPointsCost
      ? `${numberFormatter.format(log.previousPointsCost)} → ${numberFormatter.format(log.newPointsCost)} điểm`
      : `${numberFormatter.format(log.newPointsCost)} điểm`;
    const totalStockText = log.previousTotalStock !== null
      ? `${log.previousTotalStock} → ${log.newTotalStock} suất`
      : `${log.newTotalStock} suất`;
    const availStockText = log.previousAvailableStock !== null
      ? `${log.previousAvailableStock} → ${log.newAvailableStock} suất`
      : `${log.newAvailableStock} suất`;

    const metricsLine = el(
      'p',
      'byline',
      `Điểm: ${pointsText} · Tổng tồn: ${totalStockText} · Hàng đang giữ: ${log.reservedStock} suất · Tồn có thể đổi: ${availStockText}`,
    );

    const changedText = log.changedFields.length > 0
      ? `Trường thay đổi: ${log.changedFields.map((f) => fieldLabels[f] ?? f).join(', ')}`
      : 'Không thay đổi giá trị trường';
    const fieldsLine = el('p', 'byline', changedText);
    const noteLine = el('p', 'content', `Ghi chú: ${log.note}`);

    entry.append(head, actorLine, metricsLine, fieldsLine, noteLine);
    historyListNode.append(entry);
  }
}

async function loadItems() {
  const params = new URLSearchParams();
  if (filterQ.value.trim()) params.set('q', filterQ.value.trim());
  if (filterKind.value !== 'all') params.set('kind', filterKind.value);
  if (filterStatus.value !== 'all') params.set('status', filterStatus.value);
  const query = params.toString() ? `?${params}` : '';
  const data = await apiRequest(`${base}/items${query}`);
  if (!filterQ.value.trim() && filterKind.value === 'all' && filterStatus.value === 'all') {
    cachedItems = data.items;
    syncRewardDropdowns(cachedItems);
  } else if (cachedItems.length === 0) {
    const full = await apiRequest(`${base}/items`);
    cachedItems = full.items;
    syncRewardDropdowns(cachedItems);
  }
  renderSummary(data);
  renderItems(data.items);
  if (editingItem) {
    const refreshed = data.items.find((it) => it.id === editingItem.id)
      ?? cachedItems.find((it) => it.id === editingItem.id);
    if (refreshed) {
      editingItem = refreshed;
      fieldTotalStock.min = String(refreshed.reservedStock);
      updateStockPreview();
    }
  }
}

async function loadRedemptions() {
  const params = new URLSearchParams();
  if (redemptionRewardSelect.value) params.set('rewardId', redemptionRewardSelect.value);
  if (redemptionStatusSelect.value !== 'all') params.set('status', redemptionStatusSelect.value);
  if (redemptionQ.value.trim()) params.set('q', redemptionQ.value.trim());
  const query = params.toString() ? `?${params}` : '';
  const data = await apiRequest(`${base}/redemptions${query}`);
  renderRedemptions(data.redemptions);
}

async function loadHistory() {
  const params = new URLSearchParams();
  if (historyRewardSelect.value) params.set('rewardId', historyRewardSelect.value);
  if (historyQ.value.trim()) params.set('q', historyQ.value.trim());
  const query = params.toString() ? `?${params}` : '';
  const data = await apiRequest(`${base}/history${query}`);
  renderHistory(data.logs);
}

async function reloadAll() {
  await Promise.all([loadItems(), loadRedemptions(), loadHistory()]);
}

signIn.addEventListener('click', async (event) => {
  const button = event.target.closest('button[value]');
  if (!button) return;
  setStatus('Đang đăng nhập...');
  try {
    const session = await apiRequest('/auth/session', {
      method: 'POST',
      data: { credential: button.value },
    });
    token = session.token;
    accountNameNode.textContent = `${session.account.displayName} (${session.account.role})`;
    signIn.hidden = true;
    accountNode.hidden = false;
    resetEditorForm();

    try {
      await reloadAll();
      toolbar.hidden = false;
      workspace.hidden = false;
      setStatus('');
    } catch (err) {
      toolbar.hidden = true;
      workspace.hidden = true;
      setStatus(err.message, true);
    }
  } catch (err) {
    setStatus(err.message, true);
  }
});

signOut.addEventListener('click', async () => {
  try {
    if (token) {
      await apiRequest('/auth/session', { method: 'DELETE' });
    }
  } catch {
    // ignore sign-out transport errors
  }
  token = null;
  editingItem = null;
  cachedItems = [];
  accountNode.hidden = true;
  toolbar.hidden = true;
  workspace.hidden = true;
  signIn.hidden = false;
  setStatus('');
});

refreshBtn.addEventListener('click', async () => {
  refreshBtn.disabled = true;
  try {
    await reloadAll();
    setStatus('Đã làm mới kho quà, đơn đổi và nhật ký.');
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    refreshBtn.disabled = false;
  }
});

fieldTotalStock.addEventListener('input', updateStockPreview);
cancelEditBtn.addEventListener('click', () => {
  resetEditorForm();
  setStatus('Đã chuyển sang biểu mẫu thêm quà mới.');
});

rewardForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  submitRewardBtn.disabled = true;
  try {
    const expiresIso = localInputToIsoWithOffset(fieldExpiresAt.value);
    const payload = {
      kind: fieldKind.value,
      title: fieldTitle.value.trim(),
      pointsCost: Number.parseInt(fieldPointsCost.value, 10),
      totalStock: Number.parseInt(fieldTotalStock.value, 10),
      expiresAt: expiresIso,
      terms: fieldTerms.value.trim(),
      hidden: fieldHidden.checked,
      note: fieldNote.value.trim(),
    };

    if (editingItem) {
      const res = await apiRequest(`${base}/items/${encodeURIComponent(editingItem.id)}`, {
        method: 'PUT',
        data: payload,
      });
      setStatus(
        `Đã cập nhật "${res.item.title}" · Tổng tồn ${res.item.totalStock} · Đang giữ ${res.item.reservedStock} · Tồn có thể đổi ${res.item.availableStock}.`,
      );
      resetEditorForm();
    } else {
      if (fieldId.value.trim()) {
        payload.id = fieldId.value.trim();
      }
      const res = await apiRequest(`${base}/items`, {
        method: 'POST',
        data: payload,
      });
      setStatus(
        `Đã tạo quà mới "${res.item.title}" (${res.item.id}) · Tồn có thể đổi ${res.item.availableStock} suất.`,
      );
      resetEditorForm();
    }
    await reloadAll();
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    submitRewardBtn.disabled = false;
  }
});

itemFilterForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await loadItems();
  } catch (err) {
    setStatus(err.message, true);
  }
});

resetItemFilterBtn.addEventListener('click', async () => {
  filterQ.value = '';
  filterKind.value = 'all';
  filterStatus.value = 'all';
  try {
    await loadItems();
  } catch (err) {
    setStatus(err.message, true);
  }
});

redemptionFilterForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await loadRedemptions();
  } catch (err) {
    setStatus(err.message, true);
  }
});

resetRedemptionFilterBtn.addEventListener('click', async () => {
  redemptionQ.value = '';
  redemptionRewardSelect.value = '';
  redemptionStatusSelect.value = 'all';
  try {
    await loadRedemptions();
  } catch (err) {
    setStatus(err.message, true);
  }
});

historyFilterForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await loadHistory();
  } catch (err) {
    setStatus(err.message, true);
  }
});

resetHistoryFilterBtn.addEventListener('click', async () => {
  historyQ.value = '';
  historyRewardSelect.value = '';
  try {
    await loadHistory();
  } catch (err) {
    setStatus(err.message, true);
  }
});

resetEditorForm();

