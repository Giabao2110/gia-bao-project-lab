(function (root) {
  'use strict';
  const TIERS = Object.freeze({ standard: Object.freeze({ label: 'Standard', price: 150000 }), front: Object.freeze({ label: 'Front row', price: 250000 }) });
  const SCENARIOS = ['fail-once', 'always-fail', 'success', 'response-lost-once'];
  const CLEAN_URL = 'https://example.invalid/stories/buoi-sang-thanh-pho';
  const FIXED_TITLE = 'Buổi sáng ở thành phố mẫu — Ghi chép đô thị';
  const FIXED_SCHEMA = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: FIXED_TITLE, mainEntityOfPage: CLEAN_URL }, null, 2);
  const BEFORE = Object.freeze({ title: 'Bài viết', url: 'https://example.invalid/?p=7&utm_source=demo', canonical: 'https://example.invalid/stories/ban-cu', schema: '{ "@type": "Article", }' });
  const AFTER = Object.freeze({ title: FIXED_TITLE, url: CLEAN_URL, canonical: CLEAN_URL, schema: FIXED_SCHEMA });

  function quantity(value) {
    if (!['string', 'number'].includes(typeof value) || (typeof value === 'string' && !value.trim())) throw new Error('Nhập số lượng nguyên từ 1 đến 6 vé.');
    const n = Number(value);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 6) throw new Error('Số lượng phải là số nguyên từ 1 đến 6 vé.');
    return n;
  }
  function calculateCart(tier, value) {
    if (!Object.prototype.hasOwnProperty.call(TIERS, tier)) throw new Error('Hạng vé không hợp lệ.');
    const count = quantity(value);
    return { tier, label: TIERS[tier].label, quantity: count, unitPrice: TIERS[tier].price, total: count * TIERS[tier].price };
  }
  function createState(scenario = 'fail-once') {
    if (!SCENARIOS.includes(scenario)) throw new Error('Kịch bản không hợp lệ.');
    return { cart: null, status: 'empty', attempts: 0, scenario, events: [] };
  }
  function record(state, event) { return [...state.events, event].slice(-8); }
  function setCart(state, tier, value) {
    if (state.status === 'pending') throw new Error('Chờ mô phỏng kết thúc hoặc bắt đầu lại.');
    const cart = calculateCart(tier, value);
    return { ...state, cart, status: 'ready', attempts: 0, events: record(state, `Giỏ mẫu: ${cart.quantity} vé ${cart.label}, tổng ${cart.total} VND.`) };
  }
  function startPayment(state) {
    if (!state.cart || !['ready', 'failed'].includes(state.status)) throw new Error('Giỏ vé chưa sẵn sàng hoặc lượt này đã được xử lý.');
    return { ...state, status: 'pending', attempts: state.attempts + 1, events: record(state, `Lượt ${state.attempts + 1}: đang xử lý mô phỏng, nút được khóa.`) };
  }
  function finishPayment(state) {
    if (state.status !== 'pending') throw new Error('Không có lượt mô phỏng đang chờ.');
    if (state.scenario === 'response-lost-once') throw new Error('Kịch bản mất response cần ledger local và request key.');
    const failed = state.scenario === 'always-fail' || (state.scenario === 'fail-once' && state.attempts === 1);
    return { ...state, status: failed ? 'failed' : 'success', events: record(state, failed ? 'Lỗi giả lập: chưa hoàn tất. Giữ giỏ vé để thử lại.' : 'Thành công giả lập. Không tạo đơn và không thu tiền thật.') };
  }
  // Synthetic in-memory acceptance ledger. No payment provider or durable storage.
  // Do not evict old keys on capacity: that would let a retry create another receipt.
  function createLedger(capacity = 8) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 16) throw new Error('Capacity local phải từ 1 đến 16.');
    const entries = new Map();
    let commits = 0, replays = 0, conflicts = 0;
    return Object.freeze({
      accept(key, cart) {
        if (typeof key !== 'string' || !/^demo-[1-9]\d{0,5}$/.test(key)) throw new Error('Request key giả không hợp lệ.');
        if (!cart || typeof cart !== 'object') throw new Error('Giỏ vé giả không hợp lệ.');
        const checked = calculateCart(cart.tier, cart.quantity);
        const fingerprint = `${checked.tier}:${checked.quantity}`;
        if (entries.has(key)) {
          const previous = entries.get(key);
          if (previous.fingerprint !== fingerprint) {
            conflicts += 1;
            return { code: 'KEY_REUSE_CONFLICT', receipt: null, replayed: false };
          }
          replays += 1;
          return { code: 'ACCEPTED', receipt: previous.receipt, replayed: true };
        }
        if (entries.size >= capacity) return { code: 'LEDGER_FULL', receipt: null, replayed: false };
        const receipt = Object.freeze({ id: `receipt-${key}`, tier: checked.tier, quantity: checked.quantity, total: checked.total });
        entries.set(key, { fingerprint, receipt }); commits += 1;
        return { code: 'ACCEPTED', receipt, replayed: false };
      },
      stats() { return { entries: entries.size, commits, replays, conflicts }; }
    });
  }
  function settleLostResponse(state, ledger, key) {
    if (state.status !== 'pending' || state.scenario !== 'response-lost-once') throw new Error('Chỉ settle lượt pending trong kịch bản mất response.');
    const accepted = ledger.accept(key, state.cart);
    if (accepted.code !== 'ACCEPTED') {
      const message = accepted.code === 'LEDGER_FULL' ? 'Ledger demo đầy. Bắt đầu lại để tạo phiên memory mới.' : 'Key đã dùng cho giỏ khác: từ chối thay vì tạo receipt mới.';
      return { state: { ...state, status: 'failed', delivery: 'rejected', events: record(state, message) }, delivery: 'rejected', code: accepted.code, receipt: null };
    }
    const lost = state.attempts === 1 && !accepted.replayed;
    const delivery = lost ? 'response-lost' : accepted.replayed ? 'replayed' : 'received';
    const message = lost ? 'Ledger local ghi nhận 1 receipt, response giả bị mất. Retry phải giữ nguyên key.' : `Nhận lại ${accepted.receipt.id}; ${accepted.replayed ? 'replay cùng key, không ghi thêm.' : 'response local được nhận.'}`;
    return { state: { ...state, status: lost ? 'failed' : 'success', delivery, events: record(state, message) }, delivery, code: accepted.code, receipt: lost ? null : accepted.receipt };
  }
  function fixture(fixes = {}) {
    return Object.fromEntries(Object.keys(BEFORE).map(k => [k, fixes[k] ? AFTER[k] : BEFORE[k]]));
  }
  function parseSafeUrl(value) {
    try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch (_) { return null; }
  }
  function auditMetadata(data) {
    const title = String(data.title || '').trim();
    const url = parseSafeUrl(String(data.url || ''));
    const canonical = parseSafeUrl(String(data.canonical || ''));
    const clean = Boolean(url && url.href === CLEAN_URL);
    const validCanonical = Boolean(canonical && canonical.href === CLEAN_URL);
    let schema = null;
    let schemaReason = '';
    try { schema = JSON.parse(String(data.schema || '')); } catch (_) { schemaReason = 'JSON không parse được. Sửa cú pháp trước khi kiểm nội dung.'; }
    let validSchema = false;
    if (!schemaReason) {
      if (!schema || Array.isArray(schema) || typeof schema !== 'object') schemaReason = 'Schema phải là một object Article trong fixture này.';
      else if (schema['@context'] !== 'https://schema.org' || schema['@type'] !== 'Article') schemaReason = 'Fixture yêu cầu @context schema.org và @type Article.';
      else if (schema.headline !== title) schemaReason = 'headline chưa khớp Title đang hiển thị.';
      else if (schema.mainEntityOfPage !== CLEAN_URL) schemaReason = 'mainEntityOfPage chưa khớp URL sạch của fixture.';
      else { validSchema = true; schemaReason = 'JSON hợp lệ; Article, headline và mainEntityOfPage khớp rule local.'; }
    }
    return [
      { key: 'title', label: 'Title', ok: title.length >= 10 && title.length <= 70, reason: title.length >= 10 && title.length <= 70 ? 'Title có nội dung và nằm trong ngưỡng 10–70 ký tự của fixture.' : 'Rule local yêu cầu Title có 10–70 ký tự sau khi bỏ khoảng trắng đầu/cuối.' },
      { key: 'url', label: 'URL', ok: clean, reason: clean ? 'HTTPS, host demo example.invalid, slug /stories/ của bài mẫu, không query/hash.' : `URL hiện tại cần khớp đường dẫn sạch của bài mẫu: ${CLEAN_URL}.` },
      { key: 'canonical', label: 'Canonical', ok: validCanonical, reason: validCanonical ? 'Canonical khớp URL ưu tiên đã định nghĩa cho fixture.' : `Canonical cần khớp URL fixture: ${CLEAN_URL}.` },
      { key: 'schema', label: 'Structured data', ok: validSchema, reason: schemaReason }
    ];
  }
  const api = { TIERS, CLEAN_URL, BEFORE, AFTER, quantity, calculateCart, createState, setCart, startPayment, finishPayment, createLedger, settleLostResponse, fixture, auditMetadata };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FreelanceDemo = api;
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const tabs = [$('tab-ticket'), $('tab-seo')];
  function selectTab(index, focus = false, syncHash = true) {
    if (syncHash && root.location && root.history && typeof root.history.replaceState === "function") root.history.replaceState(null, "", index === 1 ? "#csg" : "#1927");
    tabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; $(tab.getAttribute('aria-controls')).hidden = i !== index; });
    if (focus) tabs[index].focus();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(i));
    tab.addEventListener('keydown', e => {
      let next;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') next = 1 - i;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = 1;
      if (next !== undefined) { e.preventDefault(); selectTab(next, true); }
    });
  });
  let state = createState();
  let dirty = false;
  let generation = 0;
  let timer = null;
  let ledger = createLedger();
  let requestSequence = 0;
  let requestKey = null;
  let receipt = null;
  function newIntent() { requestKey = `demo-${++requestSequence}`; receipt = null; state = { ...state, delivery: null }; $('conflict-result').textContent = ''; }
  const money = n => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(n);
  function cancelTimer() { generation += 1; if (timer !== null) clearTimeout(timer); timer = null; }
  function renderTicket() {
    const pending = state.status === 'pending';
    $('ticket-tier').disabled = pending;
    $('ticket-quantity').disabled = pending;
    $('payment-scenario').disabled = pending;
    $('add-cart').disabled = pending;
    $('cart-description').textContent = state.cart ? `${state.cart.quantity} vé ${state.cart.label} × ${money(state.cart.unitPrice)}` : 'Chưa có vé trong giỏ.';
    $('cart-total').textContent = money(state.cart ? state.cart.total : 0);
    const messages = { empty: 'Thêm vé trước khi chạy mô phỏng.', ready: 'Giỏ vé sẵn sàng. Chạy để quan sát state transition.', pending: 'Đang xử lý mô phỏng… Không có kết nối thanh toán.', failed: 'Lỗi giả lập. Giỏ vé được giữ lại; có thể thử lại.', success: 'Thành công giả lập. Không tạo đơn hoặc thu tiền thật.' };
    $('payment-status').textContent = dirty ? 'Bạn đang sửa lựa chọn. Cập nhật giỏ vé trước khi chạy.' : messages[state.status];
    if (!dirty && state.scenario === 'response-lost-once' && state.status === 'failed') {
      $('payment-status').textContent = state.delivery === 'response-lost' ? 'Response giả bị mất sau khi ledger đã ghi nhận. Retry cùng key để lấy lại receipt.' : 'Yêu cầu bị ledger từ chối. Xem nhật ký; có thể xóa giỏ để bắt đầu phiên mới.';
    }
    $('payment-status').dataset.state = state.status;
    $('pay').hidden = state.status === 'failed';
    $('pay').disabled = dirty || !state.cart || !['ready'].includes(state.status);
    $('pay').textContent = pending ? 'Đang mô phỏng…' : state.status === 'success' ? 'Lượt mô phỏng đã hoàn tất' : 'Chạy thanh toán giả';
    $('retry').hidden = state.status !== 'failed';
    $('retry').disabled = dirty || pending;
    $('payment-log').replaceChildren();
    state.events.forEach(event => { const li = document.createElement('li'); li.textContent = event; $('payment-log').append(li); });
    $('panel-ticket').setAttribute('aria-busy', String(pending));
    $('ledger-observation').hidden = state.scenario !== 'response-lost-once';
    $('request-key').textContent = requestKey || 'Chưa tạo key';
    const stats = ledger.stats();
    $('ledger-counts').textContent = `${stats.commits} receipt ghi nhận · ${stats.replays} replay · ${stats.conflicts} conflict · capacity 8`;
    $('probe-conflict').disabled = pending || !requestKey || (!receipt && state.delivery !== 'response-lost');
    $('receipt-detail').textContent = receipt ? `${receipt.id} · ${money(receipt.total)} · cùng receipt của lượt đầu` : 'UI chưa nhận được receipt.';
  }
  function clearTicketError() { $('ticket-error').textContent = ''; $('ticket-quantity').removeAttribute('aria-invalid'); }
  ['ticket-tier', 'ticket-quantity'].forEach(id => $(id).addEventListener('input', () => { dirty = true; clearTicketError(); renderTicket(); }));
  $('ticket-form').addEventListener('submit', e => {
    e.preventDefault();
    try { state = setCart(state, $('ticket-tier').value, $('ticket-quantity').value); newIntent(); dirty = false; clearTicketError(); renderTicket(); }
    catch (err) { $('ticket-error').textContent = err.message; $('ticket-quantity').setAttribute('aria-invalid', 'true'); $('ticket-quantity').focus(); }
  });
  function pay() {
    if (dirty) return;
    try { state = startPayment(state); } catch (_) { return; }
    renderTicket();
    const current = generation;
    timer = setTimeout(() => {
      timer = null;
      if (current !== generation) return;
      if (state.scenario === 'response-lost-once') {
        const result = settleLostResponse(state, ledger, requestKey); state = result.state; receipt = result.receipt;
      } else state = finishPayment(state);
      renderTicket();
      if (state.status === 'failed') $('retry').focus();
      else $('payment-status').focus({ preventScroll: true });
    }, 700);
  }
  $('payment-status').tabIndex = -1;
  $('probe-conflict').addEventListener('click', () => {
    if (!state.cart || !requestKey || state.status === 'pending' || (!receipt && state.delivery !== 'response-lost')) return;
    const changed = calculateCart(state.cart.tier, state.cart.quantity === 6 ? 1 : state.cart.quantity + 1);
    const result = ledger.accept(requestKey, changed);
    $('conflict-result').textContent = result.code === 'KEY_REUSE_CONFLICT' ? 'KEY_REUSE_CONFLICT: payload khác bị từ chối; receipt gốc và số commit giữ nguyên.' : 'Key chưa được ghi nhận; chạy kịch bản mất response trước khi thử xung đột.';
    renderTicket();
  });
  $('pay').addEventListener('click', pay);
  $('retry').addEventListener('click', pay);
  $('payment-scenario').addEventListener('change', () => {
    cancelTimer();
    const cart = state.cart;
    state = createState($('payment-scenario').value);
    if (cart) { state = setCart(state, cart.tier, cart.quantity); newIntent(); }
    else { requestKey = null; receipt = null; }
    renderTicket();
  });
  $('reset-ticket').addEventListener('click', () => {
    cancelTimer(); state = createState($('payment-scenario').value); ledger = createLedger(); requestSequence = 0; requestKey = null; receipt = null; dirty = false; $('ticket-tier').value = 'standard'; $('ticket-quantity').value = '2'; clearTicketError(); $('conflict-result').textContent = ''; renderTicket(); $('ticket-quantity').focus();
  });

  const fields = ['title', 'url', 'canonical', 'schema'];
  function readMetadata() { return Object.fromEntries(fields.map(k => [k, $('seo-' + k).value])); }
  function preview() {
    const m = readMetadata(); $('article-title').textContent = m.title.trim() || '(Chưa có Title)'; $('article-url').textContent = m.url;
  }
  function runAudit() {
    const data = readMetadata(); const results = auditMetadata(data);
    $('audit-results').replaceChildren();
    results.forEach(r => {
      const li = document.createElement('li'); li.className = r.ok ? 'passed' : 'failed';
      const heading = document.createElement('strong'); heading.textContent = `${r.label} · ${r.ok ? 'Đạt' : 'Cần sửa'}`;
      const reason = document.createElement('p'); reason.textContent = r.reason; li.append(heading, reason); $('audit-results').append(li);
    });
    const count = results.filter(r => r.ok).length;
    $('audit-count').textContent = `${count}/4 rule đạt`;
    $('audit-notice').textContent = 'Đã kiểm trên metadata hiện tại trong các ô nhập. Đây là kết quả fixture, không phải SEO score.';
    $('metadata-output').textContent = JSON.stringify(data, null, 2); preview();
  }
  function loadPreset(fixed) {
    fields.forEach(k => { $('fix-' + k).checked = fixed; $('seo-' + k).value = (fixed ? AFTER : BEFORE)[k]; }); runAudit();
  }
  fields.forEach(k => {
    $('fix-' + k).addEventListener('change', () => { $('seo-' + k).value = ($('fix-' + k).checked ? AFTER : BEFORE)[k]; runAudit(); });
    $('seo-' + k).addEventListener('input', () => { $('fix-' + k).checked = $('seo-' + k).value === AFTER[k]; preview(); $('audit-notice').textContent = 'Metadata đã thay đổi. Bấm Kiểm metadata hiện tại để cập nhật kết quả bên dưới.'; $('audit-count').textContent = 'Cần kiểm lại'; });
  });
  $('preset-before').addEventListener('click', () => loadPreset(false));
  $('preset-after').addEventListener('click', () => loadPreset(true));
  $('audit').addEventListener('click', runAudit);
  renderTicket(); loadPreset(false);
  if (root.location) {
    const selectFromLocation = () => selectTab(root.location.hash === '#csg' ? 1 : 0, false, false);
    selectFromLocation();
    if (typeof root.addEventListener === 'function') root.addEventListener('hashchange', selectFromLocation);
  }
})(typeof window === 'undefined' ? globalThis : window);
