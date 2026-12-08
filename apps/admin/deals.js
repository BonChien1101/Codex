'use strict';

const base = '/admin/deals';
const signIn = document.querySelector('#sign-in');
const signOut = document.querySelector('#sign-out');
const account = document.querySelector('#account');
const accountName = document.querySelector('#account-name');
const refresh = document.querySelector('#refresh');
const status = document.querySelector('#status');
const workspace = document.querySelector('#workspace');

const localTzNode = document.querySelector('#local-tz');
const clockNowNode = document.querySelector('#clock-now');
const clockInput = document.querySelector('#clock-input');
const applyClockBtn = document.querySelector('#apply-clock');
const advance30mBtn = document.querySelector('#advance-30m');
const advance2hBtn = document.querySelector('#advance-2h');
const realClockBtn = document.querySelector('#real-clock');

const formHeading = document.querySelector('#form-heading');
const cancelEditBtn = document.querySelector('#cancel-edit');
const dealForm = document.querySelector('#deal-form');
const fieldKind = document.querySelector('#field-kind');
const fieldId = document.querySelector('#field-id');
const fieldTitle = document.querySelector('#field-title');
const fieldDescription = document.querySelector('#field-description');
const fieldMarketplace = document.querySelector('#field-marketplace');
const fieldCategory = document.querySelector('#field-category');
const dealOnlyFields = document.querySelector('#deal-only-fields');
const voucherOnlyFields = document.querySelector('#voucher-only-fields');
const fieldPrice = document.querySelector('#field-price');
const fieldAffiliateUrl = document.querySelector('#field-affiliate-url');
const fieldVoucherCode = document.querySelector('#field-voucher-code');
const fieldTerms = document.querySelector('#field-terms');
const fieldStartsAt = document.querySelector('#field-starts-at');
const fieldHideAt = document.querySelector('#field-hide-at');
const fieldExpiresAt = document.querySelector('#field-expires-at');
const fieldSortOrder = document.querySelector('#field-sort-order');
const fieldHidden = document.querySelector('#field-hidden');
const fieldNote = document.querySelector('#field-note');
const submitOfferBtn = document.querySelector('#submit-offer');

const statusFilter = document.querySelector('#status-filter');
const offersList = document.querySelector('#offers-list');
const historyList = document.querySelector('#history-list');

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'medium',
});
const vndFormatter = new Intl.NumberFormat('vi-VN');

const statusLabels = {
  active: 'Đang mở',
  scheduled: 'Đã lên lịch',
  expired: 'Đã hết hạn',
  hidden_manual: 'Đã ẩn thủ công',
  hidden_scheduled: 'Đã ẩn theo lịch',
};

const actionLabels = {
  created: 'Đăng mới',
  scheduled: 'Lên lịch',
  updated: 'Cập nhật nội dung',
  hidden: 'Ẩn ưu đãi',
  unhidden: 'Hiện lại ưu đãi',
};

const fieldLabels = {
  kind: 'Loại ưu đãi',
  title: 'Tiêu đề',
  description: 'Mô tả',
  marketplaceId: 'Sàn',
  categoryId: 'Danh mục',
  priceVnd: 'Giá ưu đãi',
  voucherCode: 'Mã voucher',
  terms: 'Điều kiện',
  affiliateUrl: 'Liên kết sàn',
  startsAt: 'Thời điểm mở',
  expiresAt: 'Thời điểm hết hạn',
  hideAt: 'Thời điểm tự động ẩn',
  hidden: 'Trạng thái ẩn',
  sortOrder: 'Thứ tự hiển thị',
};

let token;
let editingId = null;
let serverNowIso = null;
let cachedOffers = [];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function browserTimeZoneLabel() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  return `${tz} (UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)})`;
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
    throw new Error('Định dạng ngày giờ local không hợp lệ.');
  }
  const [, y, m, d, hh, mm, ss = '00'] = match;
  const localDate = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss), 0);
  if (!Number.isFinite(localDate.getTime())) {
    throw new Error('Ngày giờ local không hợp lệ.');
  }
  const offsetMinutes = -localDate.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function timeNode(isoString) {
  const node = element('time', dateFormatter.format(new Date(isoString)));
  node.dateTime = isoString;
  return node;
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
    403: 'Tài khoản này không có quyền biên tập deal.',
    404: data?.message ?? 'Không tìm thấy ưu đãi yêu cầu.',
    409: data?.message ?? 'Dữ liệu ưu đãi bị xung đột. Hãy kiểm tra lại mã định danh.',
  };
  const message = Array.isArray(data?.message)
    ? data.message.join(' ')
    : (messages[response.status] ?? data?.message ?? 'Không thể hoàn tất yêu cầu.');
  const error = new Error(message);
  error.status = response.status;
  throw error;
}

function syncKindFields() {
  const isDeal = fieldKind.value === 'deal';
  dealOnlyFields.hidden = !isDeal;
  voucherOnlyFields.hidden = isDeal;
  fieldPrice.required = isDeal;
  fieldVoucherCode.required = !isDeal;
}

function resetEditorForm(referenceIso) {
  editingId = null;
  formHeading.textContent = 'Đăng hoặc lên lịch ưu đãi mới';
  cancelEditBtn.hidden = true;
  submitOfferBtn.textContent = 'Lưu ưu đãi';
  fieldId.disabled = false;
  fieldId.value = '';
  fieldKind.value = 'deal';
  fieldTitle.value = '';
  fieldDescription.value = '';
  if (fieldMarketplace.options.length > 0) fieldMarketplace.selectedIndex = 0;
  if (fieldCategory.options.length > 0) fieldCategory.selectedIndex = 0;
  fieldPrice.value = '159000';
  fieldAffiliateUrl.value = '';
  fieldVoucherCode.value = '';
  fieldTerms.value = '';
  fieldSortOrder.value = '0';
  fieldHidden.checked = false;
  fieldNote.value = '';

  const refDate = referenceIso ? new Date(referenceIso) : new Date();
  const expDate = new Date(refDate.getTime() + 7 * 24 * 60 * 60 * 1000);
  fieldStartsAt.value = toLocalInputValue(refDate.toISOString());
  fieldHideAt.value = '';
  fieldExpiresAt.value = toLocalInputValue(expDate.toISOString());
  syncKindFields();
}

function populateFormForEdit(offer) {
  editingId = offer.id;
  formHeading.textContent = `Cập nhật ưu đãi: ${offer.title}`;
  cancelEditBtn.hidden = false;
  submitOfferBtn.textContent = 'Lưu cập nhật';
  fieldKind.value = offer.kind;
  fieldId.value = offer.id;
  fieldId.disabled = true;
  fieldTitle.value = offer.title;
  fieldDescription.value = offer.description;
  fieldMarketplace.value = offer.marketplaceId;
  fieldCategory.value = offer.categoryId;
  fieldPrice.value = offer.priceVnd !== null ? String(offer.priceVnd) : '0';
  fieldAffiliateUrl.value = offer.affiliateUrl ?? '';
  fieldVoucherCode.value = offer.voucherCode ?? '';
  fieldTerms.value = offer.terms ?? '';
  fieldStartsAt.value = toLocalInputValue(offer.startsAt);
  fieldHideAt.value = offer.hideAt ? toLocalInputValue(offer.hideAt) : '';
  fieldExpiresAt.value = toLocalInputValue(offer.expiresAt);
  fieldSortOrder.value = String(offer.sortOrder);
  fieldHidden.checked = Boolean(offer.hidden);
  fieldNote.value = '';
  syncKindFields();
  formHeading.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearSession() {
  token = undefined;
  editingId = null;
  cachedOffers = [];
  signIn.hidden = false;
  account.hidden = true;
  refresh.hidden = true;
  workspace.hidden = true;
  offersList.replaceChildren();
  historyList.replaceChildren();
}

async function run(work) {
  signIn.inert = workspace.inert = true;
  signOut.disabled = refresh.disabled = true;
  status.textContent = '';
  delete status.dataset.error;
  try {
    status.textContent = (await work()) ?? '';
  } catch (error) {
    if (error.status === 401) clearSession();
    if (error.status === 403) {
      refresh.hidden = true;
      workspace.hidden = true;
      offersList.replaceChildren();
      historyList.replaceChildren();
    }
    status.dataset.error = '';
    status.textContent = error.message || 'Không thể kết nối. Hãy thử lại.';
  } finally {
    signIn.inert = workspace.inert = false;
    signOut.disabled = refresh.disabled = false;
  }
}

function populateSelectOptions(selectNode, items) {
  const previous = selectNode.value;
  selectNode.replaceChildren(...items.map((item) => new Option(item.name, item.id)));
  if (previous && items.some((item) => item.id === previous)) {
    selectNode.value = previous;
  }
}

function offerStatusBadge(offer) {
  if (offer.status === 'hidden') {
    const label = offer.hiddenReason === 'scheduled_hide'
      ? statusLabels.hidden_scheduled
      : statusLabels.hidden_manual;
    return element('span', label, 'badge badge-hidden');
  }
  return element('span', statusLabels[offer.status], `badge badge-${offer.status}`);
}

function renderOfferCard(offer) {
  const card = element('article', undefined, 'offer-card');
  card.dataset.offerId = offer.id;
  card.dataset.offerStatus = offer.status;

  const head = element('div', undefined, 'offer-head');
  const titleGroup = element('div');
  const title = element('h3', offer.title);
  const metaCode = element('p', undefined, 'byline');
  metaCode.append(
    element('code', offer.id),
    ` · ${offer.kind === 'deal' ? 'Deal' : 'Voucher'} · ${offer.marketplaceName} · ${offer.categoryName} · Thứ tự ${offer.sortOrder}`,
  );
  titleGroup.append(title, metaCode);
  head.append(titleGroup, offerStatusBadge(offer));
  card.append(head);

  const valueText = offer.kind === 'deal'
    ? `${vndFormatter.format(offer.priceVnd ?? 0)} ₫`
    : `Mã ${offer.voucherCode}`;
  card.append(element('p', `${valueText} — ${offer.description}`, 'content'));

  const scheduleLine = element('p', 'Mở từ: ', 'byline');
  scheduleLine.append(timeNode(offer.startsAt));
  if (offer.hideAt) {
    scheduleLine.append(' · Tự động ẩn: ', timeNode(offer.hideAt));
  }
  scheduleLine.append(' · Hết hạn: ', timeNode(offer.expiresAt));
  card.append(scheduleLine);

  const linkHint = element('p', undefined, 'byline');
  linkHint.append('Đường dẫn app: ', element('code', `/offers/${offer.id}`));
  card.append(linkHint);

  const cardActions = element('div', undefined, 'actions');
  const editBtn = element('button', 'Chỉnh sửa');
  editBtn.type = 'button';
  editBtn.addEventListener('click', () => populateFormForEdit(offer));
  cardActions.append(editBtn);
  card.append(cardActions);

  const currentlyHidden = offer.status === 'hidden';
  const toggleDetails = element('details', undefined, 'visibility-box');
  toggleDetails.append(element('summary', currentlyHidden ? 'Hiện lại ưu đãi' : 'Ẩn ưu đãi'));

  const toggleForm = element('form', undefined, 'visibility-form');
  const reasonLabel = element('label', 'Lý do thay đổi hiển thị');
  const reasonInput = element('input');
  reasonInput.type = 'text';
  reasonInput.required = true;
  reasonInput.maxLength = 500;
  reasonInput.placeholder = currentlyHidden
    ? 'Lý do mở lại ưu đãi trên ứng dụng'
    : 'Lý do ẩn ưu đãi khỏi feed và liên kết chi tiết';
  reasonLabel.append(reasonInput);

  const confirmBtn = element(
    'button',
    currentlyHidden ? 'Xác nhận hiện lại' : 'Xác nhận ẩn',
    currentlyHidden ? 'primary' : 'danger',
  );
  confirmBtn.type = 'submit';
  toggleForm.append(reasonLabel, confirmBtn);
  toggleForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!reasonInput.value.trim()) {
      reasonInput.value = '';
      reasonInput.reportValidity();
      return;
    }
    run(async () => {
      await api(`${base}/offers/${encodeURIComponent(offer.id)}/visibility`, {
        method: 'POST',
        body: { hidden: !currentlyHidden, note: reasonInput.value },
      });
      await loadWorkspace();
      return currentlyHidden
        ? `Đã hiện lại ưu đãi "${offer.title}".`
        : `Đã ẩn ưu đãi "${offer.title}".`;
    });
  });

  toggleDetails.append(toggleForm);
  card.append(toggleDetails);
  return card;
}

function renderOffersList() {
  const filter = statusFilter.value;
  const filtered = filter === 'all'
    ? cachedOffers
    : cachedOffers.filter((offer) => offer.status === filter);
  offersList.replaceChildren(
    ...(filtered.length
      ? filtered.map(renderOfferCard)
      : [element('p', 'Không có ưu đãi nào ở trạng thái đã chọn.', 'byline')]),
  );
}

function renderLogEntry(log) {
  const item = element('article', undefined, 'log-entry');
  item.dataset.offerId = log.offerId;
  const heading = element('strong', `${actionLabels[log.action] ?? log.action} · ${log.offerTitle}`);
  const codeSpan = element('span', ` (${log.offerId})`, 'byline');
  const headLine = element('div');
  headLine.append(heading, codeSpan);

  const byline = element('p', `${log.actorName} (${log.actorRole}) · `, 'byline');
  byline.title = log.actorId;
  byline.append(timeNode(log.recordedAt));

  item.append(headLine, byline);
  if (Array.isArray(log.changedFields) && log.changedFields.length > 0) {
    const labels = log.changedFields.map((field) => fieldLabels[field] ?? field).join(', ');
    item.append(element('p', `Trường thay đổi: ${labels}`, 'byline'));
  }
  item.append(element('p', log.note, 'content'));
  return item;
}

async function loadWorkspace({ preserveForm = false } = {}) {
  const [offersRes, historyRes] = await Promise.all([
    api(`${base}/offers`),
    api(`${base}/history`),
  ]);
  const [catalog, { logs }] = await Promise.all([offersRes.json(), historyRes.json()]);

  serverNowIso = catalog.now;
  localTzNode.textContent = browserTimeZoneLabel();
  clockNowNode.textContent = `${dateFormatter.format(new Date(catalog.now))} (${catalog.mockClockAt ? 'mô phỏng' : 'giờ thực'})`;
  clockInput.value = toLocalInputValue(catalog.now);

  populateSelectOptions(fieldMarketplace, catalog.marketplaces);
  populateSelectOptions(fieldCategory, catalog.categories);

  cachedOffers = catalog.offers;
  renderOffersList();
  historyList.replaceChildren(
    ...(logs.length ? logs.map(renderLogEntry) : [element('p', 'Chưa có nhật ký biên tập.', 'byline')]),
  );

  if (!preserveForm) {
    resetEditorForm(catalog.now);
  }
  workspace.hidden = false;
  refresh.hidden = false;
}

async function setMockClock(isoOrNull, labelMessage) {
  await api(`${base}/mock-clock`, { method: 'POST', body: { at: isoOrNull } });
  await loadWorkspace({ preserveForm: true });
  return labelMessage;
}

fieldKind.addEventListener('change', syncKindFields);
statusFilter.addEventListener('change', renderOffersList);
cancelEditBtn.addEventListener('click', () => resetEditorForm(serverNowIso));

dealForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!fieldNote.value.trim()) {
    fieldNote.value = '';
    fieldNote.reportValidity();
    return;
  }
  run(async () => {
    const startsAt = localInputToIsoWithOffset(fieldStartsAt.value);
    const expiresAt = localInputToIsoWithOffset(fieldExpiresAt.value);
    const hideAt = fieldHideAt.value.trim() ? localInputToIsoWithOffset(fieldHideAt.value) : null;
    const isDeal = fieldKind.value === 'deal';

    const payload = {
      kind: fieldKind.value,
      title: fieldTitle.value,
      description: fieldDescription.value,
      marketplaceId: fieldMarketplace.value,
      categoryId: fieldCategory.value,
      terms: fieldTerms.value,
      startsAt,
      hideAt,
      expiresAt,
      sortOrder: Number(fieldSortOrder.value || 0),
      hidden: fieldHidden.checked,
      note: fieldNote.value,
      ...(isDeal
        ? {
            priceVnd: Number(fieldPrice.value),
            affiliateUrl: fieldAffiliateUrl.value,
          }
        : {
            voucherCode: fieldVoucherCode.value,
          }),
    };

    if (editingId) {
      const response = await api(`${base}/offers/${encodeURIComponent(editingId)}`, {
        method: 'PUT',
        body: payload,
      });
      const { offer } = await response.json();
      await loadWorkspace();
      return `Đã cập nhật ưu đãi "${offer.title}".`;
    }

    if (fieldId.value.trim()) {
      payload.id = fieldId.value.trim();
    }
    const response = await api(`${base}/offers`, { method: 'POST', body: payload });
    const { offer } = await response.json();
    await loadWorkspace();
    return offer.status === 'scheduled'
      ? `Đã lên lịch ưu đãi "${offer.title}" (${offer.id}).`
      : `Đã lưu ưu đãi "${offer.title}" (${offer.id}).`;
  });
});

applyClockBtn.addEventListener('click', () => run(async () => {
  const iso = localInputToIsoWithOffset(clockInput.value);
  if (!iso) throw new Error('Hãy chọn ngày giờ local cần kiểm thử.');
  return setMockClock(iso, 'Đã áp dụng đồng hồ kiểm thử theo giờ local.');
}));

advance30mBtn.addEventListener('click', () => run(async () => {
  const baseMs = serverNowIso ? Date.parse(serverNowIso) : Date.now();
  const nextIso = new Date(baseMs + 30 * 60 * 1000).toISOString();
  return setMockClock(nextIso, 'Đã dời đồng hồ kiểm thử thêm 30 phút.');
}));

advance2hBtn.addEventListener('click', () => run(async () => {
  const baseMs = serverNowIso ? Date.parse(serverNowIso) : Date.now();
  const nextIso = new Date(baseMs + 2 * 60 * 60 * 1000).toISOString();
  return setMockClock(nextIso, 'Đã dời đồng hồ kiểm thử thêm 2 giờ.');
}));

realClockBtn.addEventListener('click', () => run(() =>
  setMockClock(null, 'Đã đặt lại đồng hồ về thời gian thực.'),
));

for (const button of signIn.querySelectorAll('button')) {
  button.addEventListener('click', () => run(async () => {
    const response = await api('/auth/session', {
      method: 'POST',
      body: { credential: button.value },
    });
    const session = await response.json();
    token = session.token;
    accountName.textContent = `${session.account.displayName} (${session.account.role})`;
    account.hidden = false;
    signIn.hidden = true;
    await loadWorkspace();
  }));
}

signOut.addEventListener('click', () => run(async () => {
  await api('/auth/session', { method: 'DELETE' });
  clearSession();
}));

refresh.addEventListener('click', () => run(() => loadWorkspace({ preserveForm: true })));

