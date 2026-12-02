(function (global) {
  'use strict';

  // Independent browser toy. No Python implementation, corpus or service client.
  const LIMIT = 2000;
  const MAX_ATTEMPTS = 3;
  const PRESETS = Object.freeze({
    benign: 'Bản ghi phát hành giả: đã cập nhật trang hướng dẫn.\nKhông có dữ liệu đăng nhập trong ghi chú này.',
    credential: '# Cấu hình hư cấu để thử bộ luật\npassword : "DEMO_ONLY_cedar-17"\napi_key = "FAKE_DEMO_key-42"',
    redacted: 'password = "[REDACTED]"\napi_key: "<removed>"',
    ambiguous: 'Ghi chú giả chỉ nhắc nhãn api_key và dấu PRIVATE KEY.\nKhông có giá trị được gán để kiểm tra.',
  });

  function initialState() {
    return { phase: 'idle', text: '', result: null, error: null,
      notification: { status: 'not_requested', recorded: 0, attempts: 0, accepted: 0 },
      trace: ['Đang chờ dữ liệu giả.'] };
  }

  function invalid(code, message) {
    return { ok: false, error: { code, message } };
  }

  function analyze(text, mode = 'normal') {
    if (typeof text !== 'string') return invalid('input_type', 'Nội dung phải là văn bản.');
    if (text.length > LIMIT) return invalid('input_limit', 'Nội dung vượt giới hạn 2.000 ký tự. Hãy rút gọn rồi chạy lại.');
    if (!text.trim()) return invalid('input_empty', 'Hãy nạp mẫu hoặc nhập dữ liệu giả trước khi phân tích.');
    if (!['normal', 'fallback', 'error'].includes(mode)) return invalid('analysis_mode', 'Chế độ phân tích không được hỗ trợ.');
    if (mode === 'error') return invalid('analysis_failed', 'Lỗi phân tích và fallback được bật trong mô phỏng. Chọn lại chế độ bình thường để phục hồi.');

    const evidence = [];
    const assignment = /\b(password|api_key|access_token)\b\s*(?:=|:)\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[^\s,;]+)/gi;
    for (const match of text.matchAll(assignment)) {
      const name = match[1].toLowerCase();
      const value = match[2].replace(/^["']|["']$/g, '').trim();
      const boundary = Math.max(text.lastIndexOf('\n', match.index - 1), text.lastIndexOf(';', match.index - 1));
      const prefix = text.slice(boundary + 1, match.index);
      const placeholder = !value || /^(?:\[redacted\]|<removed>|\*+|changeme|null|none)$/i.test(value) || value.startsWith('${');
      const example = /\b(?:example|sample)\b|ví dụ/i.test(prefix);
      const skipped = mode === 'fallback' && name !== 'password';
      const active = !placeholder && !example && !skipped;
      evidence.push({ start: match.index, end: match.index + match[0].length, name,
        active, classification: skipped ? 'skipped' : active ? 'assignment' : 'excluded',
        severity: name === 'api_key' ? 'MEDIUM' : 'HIGH',
        rule: skipped ? 'Ngoài phạm vi fallback' : placeholder ? 'Placeholder / giá trị đã che' : example ? 'Ví dụ trong cùng mệnh đề' : 'Assignment có giá trị',
        reason: skipped ? 'Fallback chỉ dò password, nên trường này chưa được đánh giá.'
          : placeholder ? 'Giá trị gốc không xuất hiện trong ví dụ; không tạo cảnh báo từ trường này.'
          : example ? 'Có dấu example/sample/ví dụ trước assignment trong cùng mệnh đề.'
          : 'Có tên trường, toán tử gán và một giá trị không thuộc các placeholder mà demo nhận biết.' });
    }
    const active = evidence.filter(item => item.active);
    const mentions = /\b(?:password|api_key|access_token|private key|ghp_)\b/i.test(text);
    const skipped = evidence.some(item => item.classification === 'skipped');
    const ambiguous = !active.length && ((mentions && !evidence.length) || skipped);
    const severity = active.some(item => item.severity === 'HIGH') ? 'HIGH' : active.length ? 'MEDIUM' : 'LOW';
    return { ok: true, degraded: mode === 'fallback', mode: mode === 'fallback' ? 'Fallback password-only (mock)' : 'Heuristic JavaScript (browser demo)',
      kind: active.length ? 'review' : ambiguous ? 'ambiguous' : 'no_match', severity,
      activeCount: active.length, evidence,
      basis: mode === 'fallback' ? 'Cơ sở giới hạn: chỉ đánh giá assignment password.'
        : active.length ? 'Cơ sở trực tiếp: cú pháp assignment. Không xác minh credential có hiệu lực.'
        : ambiguous ? 'Chưa đủ bằng chứng: có nhãn hoặc định dạng được nhắc tới, chưa có assignment được đánh giá.'
        : 'Chỉ kết luận trong phạm vi các bộ luật nhỏ của demo; không phải điểm xác suất.' };
  }

  function run(state, text, mode) {
    const result = analyze(text, mode);
    const next = initialState();
    next.text = typeof text === 'string' ? text.slice(0, LIMIT + 1) : '';
    next.trace = ['Nhận dữ liệu vào trong trình duyệt.'];
    if (!result.ok) {
      next.phase = 'error';
      next.error = result.error;
      next.trace.push(result.error.code.startsWith('input_') ? 'Input bị từ chối: ' + result.error.code : 'Phân tích mô phỏng lỗi; không tạo verdict hoặc thông báo.');
      return next;
    }
    next.result = result;
    next.phase = result.degraded ? 'degraded' : 'completed';
    next.trace.push('Input hợp lệ: ' + text.length + ' / ' + LIMIT + ' ký tự.');
    if (result.degraded) next.trace.push('Bộ luật chính lỗi (giả lập); chuyển sang fallback chỉ dò password.');
    next.trace.push('Chạy ' + result.mode + '.');
    next.trace.push('Tìm thấy ' + result.evidence.length + ' assignment; ' + result.activeCount + ' cần rà soát.');
    if (result.activeCount) {
      next.notification = { status: 'recorded', recorded: 1, attempts: 0, accepted: 0 };
      next.trace.push('Ghi nhận một thông báo mock; chưa có lần gửi nào.');
    } else {
      next.trace.push('Không tạo thông báo từ kết quả này.');
    }
    return next;
  }

  function edit(state, text) {
    const next = initialState();
    next.text = text;
    next.phase = 'dirty';
    next.trace = ['Nội dung hoặc chế độ đã đổi; kết quả cũ bị vô hiệu. Hãy phân tích lại.'];
    return next;
  }

  function canSend(state) {
    return Boolean(state.result && state.result.activeCount && !state.notification.accepted && state.notification.attempts < MAX_ATTEMPTS);
  }

  function sendMock(state, policy = 'fail-first') {
    if (!canSend(state) || !['fail-first', 'success', 'fail'].includes(policy)) return state;
    const attempts = state.notification.attempts + 1;
    const failed = policy === 'fail' || (policy === 'fail-first' && attempts === 1);
    return { ...state,
      phase: failed || state.result.degraded ? 'degraded' : 'completed',
      notification: { status: failed ? (attempts === MAX_ATTEMPTS ? 'exhausted' : 'failed') : 'mock_accepted',
        recorded: 1, attempts, accepted: failed ? 0 : 1 },
      trace: [...state.trace, 'Lần thử mock ' + attempts + ': ' + (failed ? 'lỗi mô phỏng, không tăng accepted.' : 'mock accepted; không có dịch vụ hoặc người nhận thật.')].slice(-12) };
  }

  function appendTextElement(doc, parent, tag, text, className) {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  }

  function highlight(doc, element, text, evidence) {
    element.replaceChildren();
    let position = 0;
    for (const item of evidence) {
      element.appendChild(doc.createTextNode(text.slice(position, item.start)));
      appendTextElement(doc, element, 'mark', text.slice(item.start, item.end), item.active ? 'matched' : 'excluded');
      position = item.end;
    }
    element.appendChild(doc.createTextNode(text.slice(position)));
  }

  function init(doc) {
    const el = id => doc.getElementById(id);
    let state = initialState();
    const presets = Array.from(doc.querySelectorAll('[data-preset]'));
    function render() {
      const result = state.result;
      el('input-count').textContent = el('input-text').value.length + ' / 2.000';
      el('input-text').setAttribute('aria-invalid', String(Boolean(state.error && state.error.code.startsWith('input_'))));
      const error = state.phase === 'error';
      const degraded = state.phase === 'degraded';
      const tone = error ? 'danger' : degraded || (result && result.kind !== 'no_match') ? 'warning' : result ? 'calm' : 'neutral';
      el('verdict').className = 'verdict ' + tone;
      el('result-status').className = 'badge ' + tone;
      el('result-status').textContent = error ? 'Lỗi' : degraded ? 'Degraded' : result ? 'Đã phân tích' : 'Chưa chạy';
      el('severity').textContent = error ? 'KHÔNG CÓ VERDICT' : result ? result.severity + ' · ' + result.mode : 'CHỜ PHÂN TÍCH';
      el('verdict-title').textContent = error ? 'Chưa thể hoàn tất phân tích.'
        : degraded ? 'Kết quả kèm hạn chế.'
        : result ? result.kind === 'review' ? 'Có assignment cần rà soát.' : result.kind === 'ambiguous' ? 'Chưa đủ dữ kiện.' : 'Không khớp cảnh báo của demo.'
        : state.phase === 'dirty' ? 'Dữ liệu đã thay đổi.' : 'Bắt đầu từ một ví dụ.';
      el('verdict-detail').textContent = error ? state.error.message
        : result ? (result.activeCount ? result.activeCount + ' dấu hiệu credential-like. Đây là nhận dạng cú pháp, không xác thực secret.' : 'Không có assignment được bộ luật đánh dấu cần gửi cảnh báo.')
          + (result.degraded ? ' Bộ luật chính lỗi được giả lập, fallback có phạm vi hẹp hơn.' : '')
          + (state.notification.status === 'failed' || state.notification.status === 'exhausted' ? ' Lỗi gửi mock không xóa kết quả phân tích.' : '')
        : 'Nạp mẫu hoặc nhập dữ liệu giả, rồi bấm Phân tích dữ liệu.';
      el('confidence').textContent = result ? result.basis : 'Không sử dụng điểm xác suất.';
      for (const key of ['recorded', 'attempts', 'accepted']) el(key).textContent = String(state.notification[key]);
      const messages = {
        not_requested: 'Chưa có thông báo mock để gửi.',
        recorded: 'Đã ghi nhận local; chưa thử gửi. Mỗi lượt phân tích tạo tối đa một thông báo mock.',
        failed: 'Lần gửi mock lỗi. Verdict được giữ; bạn có thể thử lại (tối đa 3 lần).',
        exhausted: 'Đã hết 3 lần thử mock. Phân tích lại để bắt đầu một vòng gửi mới.',
        mock_accepted: 'Mock accepted. Chỉ là trạng thái trong trình duyệt; không phải SNS acceptance hay bằng chứng người nhận đã nhận.',
      };
      el('notification-detail').textContent = messages[state.notification.status];
      el('send').disabled = !canSend(state);
      el('send').textContent = state.notification.accepted ? 'Mock đã chấp nhận' : state.notification.attempts ? 'Thử gửi lại (mock)' : 'Gửi thông báo mô phỏng';
      el('rules').replaceChildren();
      if (result) {
        highlight(doc, el('highlighted'), state.text, result.evidence);
        if (!result.evidence.length) appendTextElement(doc, el('rules'), 'li', result.kind === 'ambiguous' ? 'Có nhắc đến nhãn/định dạng nhưng thiếu assignment cụ thể để kết luận.' : 'Không tìm thấy assignment thuộc bộ luật demo.');
        for (const item of result.evidence) {
          const row = doc.createElement('li');
          appendTextElement(doc, row, 'strong', item.name + ' · ' + item.rule);
          appendTextElement(doc, row, 'span', item.reason);
          el('rules').appendChild(row);
        }
      } else {
        el('highlighted').textContent = 'Chưa có kết quả phân tích cho dữ liệu hiện tại.';
        appendTextElement(doc, el('rules'), 'li', state.error ? state.error.message : 'Bấm phân tích để xem bằng chứng từ dữ liệu hiện tại.');
      }
      el('timeline').replaceChildren();
      state.trace.forEach(message => appendTextElement(doc, el('timeline'), 'li', message));
    }
    function invalidate() {
      state = edit(state, el('input-text').value);
      presets.forEach(button => button.setAttribute('aria-pressed', 'false'));
      render();
    }
    presets.forEach(button => {
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        el('input-text').value = PRESETS[button.dataset.preset];
        invalidate();
        button.setAttribute('aria-pressed', 'true');
      });
    });
    el('input-text').addEventListener('input', invalidate);
    el('analysis-mode').addEventListener('change', invalidate);
    el('run').addEventListener('click', () => {
      state = run(state, el('input-text').value, el('analysis-mode').value);
      render();
      if (state.error && state.error.code.startsWith('input_')) el('input-text').focus();
    });
    el('send').addEventListener('click', () => { state = sendMock(state, el('delivery-mode').value); render(); });
    el('reset').addEventListener('click', () => {
      el('input-text').value = '';
      el('analysis-mode').value = 'normal';
      el('delivery-mode').value = 'fail-first';
      state = initialState();
      presets.forEach(button => button.setAttribute('aria-pressed', 'false'));
      render();
      el('input-text').focus();
    });
    render();
    return { getState: () => state };
  }

  const api = { LIMIT, MAX_ATTEMPTS, PRESETS, initialState, analyze, run, edit, canSend, sendMock, highlight, init };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.CyberSentinelDemo = api;
  if (typeof document !== 'undefined') init(document);
})(typeof globalThis !== 'undefined' ? globalThis : this);
