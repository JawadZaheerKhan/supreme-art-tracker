// ── Branded Dialogs (confirm / alert / prompt replacements) ──────
// Promise-returning replacements for the native browser dialogs. They
// share the existing modal-root + overlay infrastructure but render into
// a separate #dialog-root so a dialog can sit on top of an open modal
// (e.g. "are you sure?" inside the Edit form) without nuking it.
//
//   await confirmDialog({ title, message, danger, confirmText, cancelText })
//   await alertDialog({ title, message, kind })       // kind: 'info'|'warn'|'success'|'error'
//   await promptDialog({ title, message, defaultValue, placeholder })
//
// Returns: confirm → boolean, alert → undefined, prompt → string|null.
// Native confirm/alert/prompt have been removed throughout the app in
// favour of these. Keep them async-friendly: every caller awaits.
let _dialogResolve = null;
function _dialogTpl({ kind, icon, iconBg, iconColor, title, message, body, buttons }) {
  const msgHtml = message
    ? `<div class="dlg-msg">${String(message).split('\n').map(l => esc(l)).join('<br>')}</div>`
    : '';
  return `<div class="dlg-overlay" id="dlg-overlay" onmousedown="dlgBackdrop(event)">
    <div class="dlg-box dlg-${kind}" onmousedown="event.stopPropagation()">
      <div class="dlg-icon" style="background:${iconBg};color:${iconColor};">${icon}</div>
      <div class="dlg-title">${esc(title || '')}</div>
      ${msgHtml}
      ${body || ''}
      <div class="dlg-actions">${buttons}</div>
    </div>
  </div>`;
}
function dlgBackdrop(e) {
  // Click on the dim backdrop = cancel (false for confirm, null for prompt,
  // undefined for alert).
  if (e.target.id !== 'dlg-overlay') return;
  dlgClose(_dialogResolve === null ? undefined : (_lastDialogKind === 'prompt' ? null : false));
}
function dlgClose(result) {
  const root = document.getElementById('dialog-root');
  if (root) root.innerHTML = '';
  if (_dialogResolve) { const r = _dialogResolve; _dialogResolve = null; r(result); }
}
let _lastDialogKind = null;
function _showDialog(html, kind, focusSelector) {
  _lastDialogKind = kind;
  let root = document.getElementById('dialog-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'dialog-root';
    document.body.appendChild(root);
  }
  root.innerHTML = html;
  // Focus the most relevant control so Enter / Esc work without clicking.
  setTimeout(() => {
    const el = focusSelector ? root.querySelector(focusSelector) : root.querySelector('.dlg-actions .btn-primary, .dlg-actions .btn-danger, .dlg-actions .btn');
    if (el) el.focus();
  }, 30);
  return new Promise(r => { _dialogResolve = r; });
}
function confirmDialog({ title = 'Are you sure?', message = '', danger = false, confirmText = 'Confirm', cancelText = 'Cancel' } = {}) {
  const icon     = danger ? '&#9888;' : '&#10067;';   // ⚠ for danger, ❓ for question
  const iconBg   = danger ? '#fee2e2' : '#fef3c7';
  const iconColor= danger ? '#991b1b' : '#92400e';
  // Accept green, cancel red (owner, 2026-12-29). A warning ("danger") starts on Cancel, so Enter doesn't go ahead.
  const buttons = `
    <button class="btn bf-no" onclick="dlgClose(false)">${esc(cancelText)}</button>
    <button class="btn bf-yes" onclick="dlgClose(true)">${esc(confirmText)}</button>`;
  return _showDialog(_dialogTpl({ kind: danger ? 'danger' : 'confirm', icon, iconBg, iconColor, title, message, buttons }), 'confirm', danger ? '.dlg-actions .bf-no' : '.dlg-actions .bf-yes');
}
function alertDialog({ title = 'Notice', message = '', kind = 'info', okText = 'OK' } = {}) {
  const map = {
    info:    { icon: '&#9432;',  iconBg: '#dbeafe', iconColor: '#1e40af' },   // ⓘ
    warn:    { icon: '&#9888;',  iconBg: '#fef3c7', iconColor: '#92400e' },   // ⚠
    success: { icon: '&#10003;', iconBg: '#dcfce7', iconColor: '#166534' },   // ✓
    error:   { icon: '&#10007;', iconBg: '#fee2e2', iconColor: '#991b1b' },   // ✗
  };
  const m = map[kind] || map.info;
  const buttons = `<button class="btn btn-primary" onclick="dlgClose()">${esc(okText)}</button>`;
  return _showDialog(_dialogTpl({ kind, icon: m.icon, iconBg: m.iconBg, iconColor: m.iconColor, title, message, buttons }), 'alert');
}
function promptDialog({ title = 'Input', message = '', defaultValue = '', placeholder = '', confirmText = 'OK', cancelText = 'Cancel' } = {}) {
  const body = `<input id="dlg-input" class="dlg-input" type="text" value="${esc(defaultValue)}" placeholder="${esc(placeholder)}" onkeydown="if(event.key==='Enter'){event.preventDefault();dlgClose(document.getElementById('dlg-input').value);}else if(event.key==='Escape'){dlgClose(null);}">`;
  const buttons = `
    <button class="btn bf-no" onclick="dlgClose(null)">${esc(cancelText)}</button>
    <button class="btn bf-yes" onclick="dlgClose(document.getElementById('dlg-input').value)">${esc(confirmText)}</button>`;
  return _showDialog(_dialogTpl({ kind: 'prompt', icon: '&#9998;', iconBg: '#dbeafe', iconColor: '#1e40af', title, message, body, buttons }), 'prompt', '#dlg-input');
}
// Global Escape closes the topmost dialog like the native one would.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const root = document.getElementById('dialog-root');
  if (root && root.innerHTML) {
    dlgClose(_lastDialogKind === 'prompt' ? null : (_lastDialogKind === 'confirm' ? false : undefined));
  }
});

