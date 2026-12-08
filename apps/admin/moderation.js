'use strict';

const base = '/admin/moderation';
const signIn = document.querySelector('#sign-in');
const signOut = document.querySelector('#sign-out');
const account = document.querySelector('#account');
const accountName = document.querySelector('#account-name');
const refresh = document.querySelector('#refresh');
const status = document.querySelector('#status');
const workspace = document.querySelector('#workspace');
const queue = document.querySelector('#queue');
const history = document.querySelector('#history');
const imageUrls = new Set();
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });
const actions = { published: 'Công khai bài', hidden: 'Ẩn bài', keep: 'Giữ bài công khai' };
let token;

async function api(path, { method, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  if (response.ok) return response;

  const data = await response.json().catch(() => null);
  const messages = {
    401: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
    403: 'Tài khoản này không có quyền kiểm duyệt.',
    404: 'Bài không còn trong hàng đợi. Hãy làm mới.',
    409: 'Hàng đợi đã thay đổi. Hãy làm mới trước khi lưu quyết định.',
  };
  const error = new Error(messages[response.status] ?? data?.message ?? 'Không thể hoàn tất yêu cầu.');
  error.status = response.status;
  throw error;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function time(value) {
  const node = element('time', date.format(new Date(value)));
  node.dateTime = value;
  return node;
}

function clearQueue() {
  queue.replaceChildren();
  for (const url of imageUrls) URL.revokeObjectURL(url);
  imageUrls.clear();
}

function clearSession() {
  token = undefined;
  signIn.hidden = false;
  account.hidden = true;
  refresh.hidden = true;
  workspace.hidden = true;
  clearQueue();
  history.replaceChildren();
}

async function run(work) {
  signIn.inert = workspace.inert = true;
  signOut.disabled = refresh.disabled = true;
  status.textContent = '';
  delete status.dataset.error;
  try {
    status.textContent = await work() ?? '';
  } catch (error) {
    if (error.status === 401) clearSession();
    if (error.status === 403) {
      refresh.hidden = workspace.hidden = true;
      clearQueue();
      history.replaceChildren();
    }
    status.dataset.error = '';
    status.textContent = error.status ? error.message : 'Không thể kết nối. Hãy thử lại.';
  } finally {
    signIn.inert = workspace.inert = false;
    signOut.disabled = refresh.disabled = false;
  }
}

function decisionForm(post) {
  const form = element('form');
  const actionLabel = element('label', 'Quyết định');
  const action = element('select');
  action.required = true;
  action.add(new Option('Chọn quyết định', ''));
  action.add(new Option(actions[post.status === 'pending' ? 'published' : 'keep'],
    post.status === 'pending' ? 'published' : 'keep'));
  action.add(new Option(actions.hidden, 'hidden'));
  actionLabel.append(action);

  const reasonLabel = element('label', 'Lý do quyết định');
  const reason = element('textarea');
  reason.required = true;
  reason.maxLength = 500;
  reason.rows = 2;
  reasonLabel.append(reason);
  const submit = element('button', 'Lưu quyết định', 'primary');
  form.append(actionLabel, reasonLabel, submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!reason.value.trim()) {
      reason.value = '';
      reason.reportValidity();
      return;
    }
    run(async () => {
      await api(`${base}/posts/${post.id}/decisions`, {
        method: 'POST',
        body: { action: action.value, reason: reason.value, reportIds: post.reports.map(({ id }) => id) },
      });
      submit.disabled = true;
      await loadWorkspace();
      return 'Đã lưu quyết định.';
    });
  });
  return form;
}

function postCard(post) {
  const card = element('details');
  const summary = element('summary', post.title);
  const label = post.status === 'pending' ? 'Chờ duyệt' : `${post.reports.length} báo cáo`;
  summary.append(element('span', ` (${label})`));
  card.append(summary, element('p', post.authorName, 'byline'), element('p', post.body, 'content'));

  if (post.linkUrl) {
    const link = element('a', 'Mở liên kết đính kèm');
    link.href = post.linkUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    card.append(link);
  }
  if (post.hasImage) {
    const preview = element('p', 'Đang tải ảnh…');
    card.append(preview);
    card.addEventListener('toggle', async () => {
      if (!card.open) return;
      try {
        const response = await api(`/community/posts/${post.id}/image`);
        const blob = await response.blob();
        if (!card.isConnected) return;
        const image = element('img');
        image.alt = 'Ảnh đính kèm của bài';
        image.src = URL.createObjectURL(blob);
        imageUrls.add(image.src);
        preview.replaceWith(image);
      } catch {
        preview.textContent = 'Không thể tải ảnh. Hãy làm mới hàng đợi.';
      }
    }, { once: true });
  }
  if (post.reports.length) {
    const reports = element('ul');
    for (const report of post.reports) {
      const item = element('li');
      const byline = element('div', `${report.reporterName} · `, 'byline');
      byline.append(time(report.createdAt));
      item.append(byline, element('p', report.reason, 'content'));
      reports.append(item);
    }
    card.append(element('h3', 'Lý do báo cáo'), reports);
  }
  card.append(decisionForm(post));
  return card;
}

function historyEntry(decision) {
  const entry = element('article', undefined, 'decision');
  const heading = element('strong', `${actions[decision.action]} · ${decision.postTitle}`);
  const byline = element('p', `${decision.actorName} · `, 'byline');
  byline.title = decision.actorId;
  byline.append(time(decision.decidedAt));
  entry.append(heading, byline, element('p', decision.reason, 'content'));
  return entry;
}

async function loadWorkspace() {
  const [queueResponse, historyResponse] = await Promise.all([
    api(`${base}/queue`), api(`${base}/history`),
  ]);
  const [{ posts }, { decisions }] = await Promise.all([queueResponse.json(), historyResponse.json()]);
  clearQueue();
  queue.replaceChildren(...(posts.length ? posts.map(postCard) : [element('p', 'Hàng đợi đang trống.')]));
  history.replaceChildren(...(decisions.length
    ? decisions.map(historyEntry) : [element('p', 'Chưa có quyết định.')]));
  workspace.hidden = false;
}

for (const button of signIn.querySelectorAll('button')) {
  button.addEventListener('click', () => run(async () => {
    const response = await api('/auth/session', { method: 'POST', body: { credential: button.value } });
    const session = await response.json();
    token = session.token;
    accountName.textContent = session.account.displayName;
    account.hidden = false;
    signIn.hidden = true;
    refresh.hidden = false;
    await loadWorkspace();
  }));
}

signOut.addEventListener('click', () => run(async () => {
  await api('/auth/session', { method: 'DELETE' });
  clearSession();
}));
refresh.addEventListener('click', () => run(loadWorkspace));
