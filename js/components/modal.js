const activeModals = [];

function getModalRoot() {
  return document.getElementById('modal-root');
}

function mountContent(container, content) {
  if (!content) return;
  if (typeof content === 'string') {
    container.innerHTML = content;
  } else if (content instanceof Node) {
    container.appendChild(content);
  }
}

function createOverlay({
  isSheet = false,
  title = '',
  content = '',
  footer = '',
  closeOnBackdrop = true,
  showClose = true,
  onClose = null
}) {
  const root = getModalRoot();
  if (!root) throw new Error('未找到 #modal-root 容器');

  const backdrop = document.createElement('div');
  backdrop.className = isSheet ? 'modal-backdrop is-sheet' : 'modal-backdrop';

  const panel = document.createElement('div');
  panel.className = isSheet ? 'bottom-sheet' : 'modal-dialog';

  if (isSheet) {
    const handle = document.createElement('div');
    handle.className = 'sheet-handle';
    panel.appendChild(handle);
  }

  if (title || showClose) {
    const header = document.createElement('div');
    header.className = 'modal-header';

    const titleEl = document.createElement('div');
    titleEl.className = 'modal-title';
    titleEl.textContent = title;
    header.appendChild(titleEl);

    if (showClose) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn-icon';
      closeBtn.setAttribute('aria-label', '关闭');
      closeBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`;
      closeBtn.addEventListener('click', () => instance.close());
      header.appendChild(closeBtn);
    }

    panel.appendChild(header);
  }

  const bodyEl = document.createElement('div');
  bodyEl.className = 'modal-body';
  mountContent(bodyEl, content);
  panel.appendChild(bodyEl);

  let footerEl = null;
  if (footer) {
    footerEl = document.createElement('div');
    footerEl.className = 'modal-footer';
    mountContent(footerEl, footer);
    panel.appendChild(footerEl);
  }

  backdrop.appendChild(panel);
  root.appendChild(backdrop);

  let closed = false;
  const instance = {
    el: backdrop,
    panelEl: panel,
    bodyEl,
    footerEl,
    close() {
      if (closed) return;
      closed = true;
      backdrop.remove();
      const idx = activeModals.indexOf(instance);
      if (idx !== -1) activeModals.splice(idx, 1);
      if (typeof onClose === 'function') onClose();
    }
  };

  if (closeOnBackdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) instance.close();
    });
  }

  activeModals.push(instance);
  return instance;
}

export function openModal(options = {}) {
  return createOverlay({ ...options, isSheet: false });
}

export function openSheet(options = {}) {
  return createOverlay({ ...options, isSheet: true });
}

export function openImageViewer(src, caption = '') {
  const wrap = document.createElement('div');
  wrap.className = 'flex-col items-center gap-sm';

  const img = document.createElement('img');
  img.src = src;
  img.alt = caption || '图片预览';
  img.style.borderRadius = '12px';
  img.style.maxHeight = '62vh';
  img.style.objectFit = 'contain';
  wrap.appendChild(img);

  if (caption) {
    const cap = document.createElement('div');
    cap.className = 'text-sm text-secondary text-center';
    cap.textContent = caption;
    wrap.appendChild(cap);
  }

  return openModal({
    title: '查看图片',
    content: wrap
  });
}

export function closeAllModals() {
  while (activeModals.length) {
    activeModals[activeModals.length - 1].close();
  }
}
