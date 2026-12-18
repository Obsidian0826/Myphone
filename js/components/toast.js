export function showToast(message, type = 'info', duration = 2300) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const item = document.createElement('div');
  item.className = `toast-item${type === 'success' ? ' toast-success' : type === 'error' ? ' toast-error' : ''}`;
  item.textContent = String(message || '');
  root.appendChild(item);

  requestAnimationFrame(() => {
    item.classList.add('toast-show');
  });

  window.setTimeout(() => {
    item.classList.remove('toast-show');
    window.setTimeout(() => item.remove(), 220);
  }, duration);
}

export function confirmDialog({
  title = '确认操作',
  message = '',
  confirmText = '确认',
  cancelText = '取消',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    if (!root) {
      resolve(window.confirm(message || title));
      return;
    }

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'modal-dialog';

    const header = document.createElement('div');
    header.className = 'modal-header';
    const titleEl = document.createElement('div');
    titleEl.className = 'modal-title';
    titleEl.textContent = title;
    header.appendChild(titleEl);

    const body = document.createElement('div');
    body.className = 'modal-body';
    const msgEl = document.createElement('div');
    msgEl.className = 'text-secondary';
    msgEl.style.whiteSpace = 'pre-wrap';
    msgEl.textContent = message;
    body.appendChild(msgEl);

    const footer = document.createElement('div');
    footer.className = 'modal-footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary btn-sm';
    cancelBtn.textContent = cancelText;

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = `btn btn-sm ${danger ? 'btn-danger-solid' : 'btn-primary'}`;
    okBtn.textContent = confirmText;

    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);

    dialog.appendChild(header);
    dialog.appendChild(body);
    dialog.appendChild(footer);
    backdrop.appendChild(dialog);
    root.appendChild(backdrop);

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      backdrop.remove();
      resolve(val);
    };

    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
  });
}
