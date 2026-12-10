// ===== 設定の保存・読み込み（初回デフォルト: Menu ON・Comment OFF） =====
const STORAGE_KEY_MENU = 'tt_clean_viewer_show_menu';
const STORAGE_KEY_COMMENT = 'tt_clean_viewer_show_comment';

function loadBoolPref(key, fallback) {
  try {
    const val = window.localStorage.getItem(key);
    if (val === '1') return true;
    if (val === '0') return false;
  } catch {
    // ストレージアクセス不可環境ではデフォルト値を使用
  }
  return fallback;
}

function saveBoolPref(key, val) {
  try {
    window.localStorage.setItem(key, val ? '1' : '0');
  } catch {
    // 無視
  }
}

let showMenu = loadBoolPref(STORAGE_KEY_MENU, true);
let showComment = loadBoolPref(STORAGE_KEY_COMMENT, false);
let cleanMode = false;
let cleanEnteredFullscreen = false;
let shouldAutoCollapseMenu = true;
let lastCollapseClickAt = 0;
let isDescExpanded = false;
let lastVideoKey = '';
let copyFeedbackTimer = null;
let cleanToastTimer = null;
let isProgrammaticClick = false;
let pendingScrollRestore = null;
let restoreReleaseTimer = null;

// パフォーマンス・スクロール安定化用の状態管理
let wheelCooldownUntil = 0;
let hasCleanHideApplied = false;
let hasFeedFitApplied = false;
let cachedSidebarEl = null;
let cachedTopPillEl = null;

const MENU_BTN_ID = 'tt-btn-menu';
const RIGHT_WRAP_ID = 'tt-right-controls';
const COMMENT_BTN_ID = 'tt-btn-comment';
const SEARCH_FORM_ID = 'tt-top-search-form';
const SEARCH_INPUT_ID = 'tt-top-search-input';
const APP_OVERLAY_ID = 'tt-app-overlay';
const CLEAN_ZONE_ID = 'tt-clean-zone';
const CLEAN_BTN_ID = 'tt-btn-clean';
const CLEAN_TOAST_ID = 'tt-clean-toast';

const CUSTOM_SELECTOR = `#${MENU_BTN_ID}, #${RIGHT_WRAP_ID}, #${SEARCH_FORM_ID}, #${APP_OVERLAY_ID}, #${CLEAN_ZONE_ID}, #${CLEAN_TOAST_ID}`;

const ICONS = {
  like: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
  comment: '<svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>',
  bookmark: '<svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor"><path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>',
  share: '<svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/></svg>'
};

function programmaticClick(el) {
  if (!el) return;
  isProgrammaticClick = true;
  try {
    el.click();
  } finally {
    isProgrammaticClick = false;
  }
}

// ===== 1. カスタムUI作成・状態更新 =====
function isCustomUI(el) {
  if (!el || el.nodeType !== 1) return false;
  return Boolean(el.closest?.(CUSTOM_SELECTOR) || el.querySelector?.(CUSTOM_SELECTOR));
}

function copyViaExecCommand(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;pointer-events:none;';
  ta.addEventListener('copy', (ev) => ev.stopPropagation());
  document.body.appendChild(ta);

  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

async function copyTextToClipboard(text) {
  if (!text) return false;

  if (copyViaExecCommand(text)) {
    return true;
  }

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

function getCurrentVideoPageUrl(video) {
  const pathMatch = window.location.pathname.match(/^\/@([^/]+)\/video\/(\d+)/);
  if (pathMatch) {
    return `${window.location.origin}/@${pathMatch[1]}/video/${pathMatch[2]}`;
  }

  if (/\/video\/\d+/.test(window.location.pathname)) {
    return window.location.href;
  }

  if (video) {
    let cur = video;
    while (cur && cur !== document.body) {
      if (cur !== video && cur.querySelectorAll('video').length > 1) break;
      const link = cur.querySelector('a[href*="/video/"]');
      if (link) {
        const href = link.getAttribute('href') || '';
        if (/\/video\/\d+/.test(href)) {
          return new URL(href, window.location.origin).href;
        }
      }
      cur = cur.parentElement;
    }
  }

  return window.location.href;
}

function getShareUrl() {
  const pane = findCommentPane();
  const linkText = pane?.querySelector('[data-e2e="browse-video-link"]')?.textContent?.trim();
  if (linkText && /^https?:\/\//i.test(linkText)) {
    return linkText;
  }

  return getCurrentVideoPageUrl(findActiveVideo());
}

function showCleanToast() {
  const toast = document.getElementById(CLEAN_TOAST_ID);
  if (!toast) return;

  clearTimeout(cleanToastTimer);
  toast.textContent = 'Cleanモード ON — Escキー または 画面左上ホバーで解除';
  toast.classList.add('is-visible');

  cleanToastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 2800);
}

function hideCleanToast() {
  clearTimeout(cleanToastTimer);
  const toast = document.getElementById(CLEAN_TOAST_ID);
  if (toast) toast.classList.remove('is-visible');
}

function ensureUI() {
  if (!document.body) return;

  if (!document.getElementById(MENU_BTN_ID)) {
    const btn = document.createElement('button');
    btn.id = MENU_BTN_ID;
    btn.className = 'tt-ext-toggle-btn';
    btn.type = 'button';
    btn.textContent = 'Menu';
    btn.title = '左サイドバーの表示 / 非表示を切り替え';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleMenu();
    });
    document.body.appendChild(btn);
  }

  if (!document.getElementById(CLEAN_ZONE_ID)) {
    const zone = document.createElement('div');
    zone.id = CLEAN_ZONE_ID;

    const cleanBtn = document.createElement('button');
    cleanBtn.id = CLEAN_BTN_ID;
    cleanBtn.className = 'tt-ext-toggle-btn';
    cleanBtn.type = 'button';
    cleanBtn.textContent = 'Clean';
    cleanBtn.title = '全画面化＋全UI非表示（ON中はEscキーまたは画面左上ホバーで解除）';
    cleanBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleCleanMode();
    });

    zone.appendChild(cleanBtn);
    document.body.appendChild(zone);
  }

  if (!document.getElementById(CLEAN_TOAST_ID)) {
    const toast = document.createElement('div');
    toast.id = CLEAN_TOAST_ID;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }

  if (!document.getElementById(RIGHT_WRAP_ID)) {
    const wrap = document.createElement('div');
    wrap.id = RIGHT_WRAP_ID;

    const commentBtn = document.createElement('button');
    commentBtn.id = COMMENT_BTN_ID;
    commentBtn.className = 'tt-ext-toggle-btn';
    commentBtn.type = 'button';
    commentBtn.textContent = 'Comment';
    commentBtn.title = '右コメント欄の表示 / 非表示を切り替え';
    commentBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleComment();
    });

    wrap.appendChild(commentBtn);
    document.body.appendChild(wrap);
  }

  if (!document.getElementById(SEARCH_FORM_ID)) {
    const form = document.createElement('form');
    form.id = SEARCH_FORM_ID;

    const input = document.createElement('input');
    input.id = SEARCH_INPUT_ID;
    input.type = 'search';
    input.placeholder = '検索';
    input.autocomplete = 'off';

    ['keydown', 'keyup', 'keypress'].forEach((ev) => {
      input.addEventListener(ev, (e) => e.stopPropagation());
    });

    const submit = document.createElement('button');
    submit.id = 'tt-top-search-submit';
    submit.type = 'submit';
    submit.setAttribute('aria-label', '検索');
    submit.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';

    form.appendChild(input);
    form.appendChild(submit);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const q = input.value.trim();
      if (!q) return;
      window.location.href = `https://www.tiktok.com/search?q=${encodeURIComponent(q)}`;
    });

    document.body.appendChild(form);
  }

  if (!document.getElementById(APP_OVERLAY_ID)) {
    const overlay = document.createElement('div');
    overlay.id = APP_OVERLAY_ID;
    overlay.className = 'tt-hidden-ui';
    overlay.innerHTML = `
      <div class="tt-app-info">
        <div class="tt-app-author" data-role="author"></div>
        <div class="tt-app-desc" data-role="desc"></div>
        <div class="tt-app-music" data-role="music"></div>
      </div>
      <div class="tt-app-actions">
        <button type="button" class="tt-app-action-btn" data-action="like" aria-label="いいね">
          <span class="tt-app-action-circle">${ICONS.like}</span>
          <span class="tt-app-action-count" data-count="like"></span>
        </button>
        <button type="button" class="tt-app-action-btn" data-action="comment" aria-label="コメント">
          <span class="tt-app-action-circle">${ICONS.comment}</span>
          <span class="tt-app-action-count" data-count="comment"></span>
        </button>
        <button type="button" class="tt-app-action-btn" data-action="bookmark" aria-label="ブックマーク">
          <span class="tt-app-action-circle">${ICONS.bookmark}</span>
          <span class="tt-app-action-count" data-count="bookmark"></span>
        </button>
        <button type="button" class="tt-app-action-btn" data-action="share" aria-label="URLをコピー">
          <span class="tt-app-action-circle">${ICONS.share}</span>
          <span class="tt-app-action-count" data-count="share"></span>
        </button>
      </div>
    `;

    overlay.querySelector('[data-role="author"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const pane = findCommentPane();
      const link = pane?.querySelector('a[href^="/@"]');
      if (link) link.click();
    });

    overlay.querySelector('[data-role="desc"]').addEventListener('click', (e) => {
      e.stopPropagation();
      isDescExpanded = !isDescExpanded;
      e.currentTarget.classList.toggle('is-expanded', isDescExpanded);
    });

    overlay.querySelector('[data-action="like"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const actions = getPaneActions(findCommentPane());
      if (actions.likeBtn) programmaticClick(actions.likeBtn);
      setTimeout(syncAppOverlay, 180);
      setTimeout(syncAppOverlay, 600);
    });

    overlay.querySelector('[data-action="comment"]').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleComment();
    });

    overlay.querySelector('[data-action="bookmark"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const actions = getPaneActions(findCommentPane());
      if (actions.bookmarkBtn) programmaticClick(actions.bookmarkBtn);
      setTimeout(syncAppOverlay, 180);
      setTimeout(syncAppOverlay, 600);
    });

    overlay.querySelector('[data-action="share"]').addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const btn = e.currentTarget;
      const countEl = btn.querySelector('[data-count="share"]');
      const urlToCopy = getShareUrl();

      clearTimeout(copyFeedbackTimer);
      btn.classList.remove('is-copied', 'is-copy-error');

      const copied = await copyTextToClipboard(urlToCopy);
      if (copied) {
        btn.classList.add('is-copied');
        countEl.textContent = 'Copied';
      } else {
        btn.classList.add('is-copy-error');
        countEl.textContent = 'Failed';
      }

      copyFeedbackTimer = setTimeout(() => {
        btn.classList.remove('is-copied', 'is-copy-error');
        syncAppOverlay();
      }, 1600);
    });

    document.body.appendChild(overlay);
  }
}

// サイドバーおよび展開中の左サブドロワー（通知・検索・詳細等）の右端を取得
function getLeftSidePanelInfo() {
  const sidebar = findLeftSidebar();
  if (!sidebar || sidebar.classList.contains('tt-hidden-sidebar')) {
    return { sidebar: null, sidebarRight: 0, drawerEl: null, totalRight: 0 };
  }

  const sRect = sidebar.getBoundingClientRect();
  if (sRect.width < 20) {
    return { sidebar, sidebarRight: 0, drawerEl: null, totalRight: 0 };
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let maxRight = sRect.right;
  let drawerEl = null;

  const nodes = document.querySelectorAll('div, section, aside, nav');
  for (const el of nodes) {
    if (el === sidebar || isCustomUI(el)) continue;
    if (el.closest('.tt-hidden-comment, .tt-hidden-sidebar, .tt-clean-hide')) continue;
    if (el.contains(sidebar) || el.querySelector('video')) continue;

    const r = el.getBoundingClientRect();
    if (r.height < vh * 0.45 || r.top > 90) continue;
    if (r.left < -10 || r.left > sRect.right + 40) continue;
    if (r.width < 180 || r.width > Math.min(560, vw * 0.65)) continue;
    if (r.right <= sRect.right + 80 || r.right > vw * 0.72) continue;

    if (el.querySelector('article, [data-e2e="recommend-list-item-container"], [data-e2e="comment-list"]')) continue;

    const cs = window.getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) continue;
    if (cs.pointerEvents === 'none') continue;

    const bg = cs.backgroundColor || '';
    const hasBg = bg !== '' && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
    const hasBorder = (parseFloat(cs.borderRightWidth) || 0) > 0;
    const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
    const hasInteractive = Boolean(el.querySelector('button, a, input, [role="button"], [role="tab"]'));

    if ((hasBg || hasBorder || hasShadow) && hasInteractive && r.right > maxRight) {
      maxRight = r.right;
      drawerEl = el;
    }
  }

  return {
    sidebar,
    sidebarRight: Math.round(sRect.right),
    drawerEl,
    totalRight: Math.round(maxRight)
  };
}

// 個別動画モーダル上部の純正検索バー（「関連するコンテンツを見つける」）や×ボタンを検出して下端位置も返す
function getNativeTopOverlayInfo(leftPanelInfo) {
  const vw = window.innerWidth;
  let bottom = 0;
  let found = false;

  const closeBtn = document.querySelector('[data-e2e="browse-close"]');
  if (closeBtn) {
    const r = closeBtn.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.top <= 90) {
      found = true;
      bottom = Math.max(bottom, r.bottom);
    }
  }

  const drawerEl = leftPanelInfo?.drawerEl || null;
  const sidebarEl = leftPanelInfo?.sidebar || null;

  for (const input of document.querySelectorAll('input')) {
    if (isCustomUI(input)) continue;
    if (drawerEl && drawerEl.contains(input)) continue;
    if (sidebarEl && sidebarEl.contains(input)) continue;

    const r = input.getBoundingClientRect();
    if (r.width < 120 || r.height < 20 || r.top < 0 || r.top > 90) continue;

    const form = input.closest('form');
    const fr = form ? form.getBoundingClientRect() : r;
    const box = fr.height <= 80 && fr.top <= 90 ? fr : r;

    if (!found && box.right < vw * 0.45 && box.left < 160) continue;

    found = true;
    bottom = Math.max(bottom, box.bottom);
  }

  return {
    hasNativeTop: found,
    isBrowseModal: Boolean(closeBtn && closeBtn.getBoundingClientRect().width > 0),
    bottom: Math.round(bottom)
  };
}

function hasNativeTopOverlayBar() {
  return getNativeTopOverlayInfo(getLeftSidePanelInfo()).hasNativeTop;
}

// フォロー中・友達ページ判定（旧カードレイアウトの余白・ポスター補正対象）
function isFollowingCardFeedPage() {
  const path = window.location.pathname;
  return path === '/following' || path.startsWith('/following/') || path === '/friends' || path.startsWith('/friends/');
}

// 動画左上にある純正音量アイコン・音量バーを検出
function findTopLeftVideoControl() {
  const video = findActiveVideo();
  if (!video) return null;

  const vr = video.getBoundingClientRect();
  if (vr.width < 120 || vr.height < 120) return null;

  let container = video.parentElement;
  for (let depth = 0; depth < 7 && container && container !== document.body; depth++) {
    if (container.querySelectorAll('video').length > 1) break;

    const candidates = container.querySelectorAll(
      '[data-e2e*="sound" i], [data-e2e*="volume" i], [data-e2e*="mute" i], [aria-label*="音量"], [aria-label*="ミュート"], [aria-label*="volume" i], [aria-label*="mute" i], [class*="Volume" i], [class*="Voice" i], [class*="Sound" i], [role="slider"]'
    );

    for (const el of candidates) {
      if (isCustomUI(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 14 || r.height < 14 || r.width > 260 || r.height > 90) continue;
      if (
        r.top >= Math.max(0, vr.top - 10) &&
        r.top <= Math.max(90, vr.top + 80) &&
        r.left >= Math.max(0, vr.left - 10) &&
        r.left <= vr.left + 150
      ) {
        return r;
      }
    }

    container = container.parentElement;
  }

  return null;
}

function isValidTopRightPill(el, commentPane) {
  if (!el || !el.isConnected) return null;
  if (isCustomUI(el) || el.querySelector('video')) return null;
  if (el.closest('.tt-hidden-comment, .tt-hidden-sidebar, .tt-clean-hide')) return null;
  if (commentPane && (commentPane === el || commentPane.contains(el))) return null;

  const vw = window.innerWidth;
  const r = el.getBoundingClientRect();
  if (
    r.width >= 60 &&
    r.width <= 300 &&
    r.height >= 28 &&
    r.height <= 72 &&
    r.top >= 0 &&
    r.top <= 68 &&
    r.right >= vw - 50 &&
    r.left >= vw * 0.45 &&
    el.querySelector('button, a, [role="button"], img, svg')
  ) {
    return { el, r, area: r.width * r.height };
  }
  return null;
}

// 右上の純正ピル（コイン・アプリ・プロフィール等）を軽量キャッシュ付きで検出
function findTopRightNativePill(commentPane) {
  const cached = isValidTopRightPill(cachedTopPillEl, commentPane);
  if (cached) return cached;
  cachedTopPillEl = null;

  const candidates = [];
  const selectors = 'header, nav, [class*="TopAction" i], [class*="HeaderRight" i], [class*="Right" i], [class*="Fixed" i], [class*="TopBar" i]';

  for (const el of document.querySelectorAll(selectors)) {
    const hit = isValidTopRightPill(el, commentPane);
    if (hit) candidates.push(hit);
  }

  if (candidates.length === 0) {
    for (const el of document.querySelectorAll('section, aside, div')) {
      const hit = isValidTopRightPill(el, commentPane);
      if (hit) candidates.push(hit);
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.area - a.area);
  cachedTopPillEl = candidates[0].el;
  return candidates[0];
}

function isVideoScreen() {
  const path = window.location.pathname;

  if (/\/video\/\d+/.test(path) || document.querySelector('[data-e2e="browse-video"]')) {
    return true;
  }

  if (
    path.startsWith('/search') ||
    path.startsWith('/messages') ||
    path.startsWith('/upload') ||
    path.startsWith('/tiktokstudio') ||
    path.startsWith('/setting') ||
    path.startsWith('/explore') ||
    /^\/@[^/]+\/?$/.test(path)
  ) {
    return false;
  }

  if (['/', '/foryou', '/following', '/friends'].includes(path)) {
    return true;
  }

  const activeVideo = findActiveVideo();
  if (activeVideo) {
    const r = activeVideo.getBoundingClientRect();
    if (r.width >= 180 && r.height >= window.innerHeight * 0.5) {
      return true;
    }
  }

  return false;
}

function isCommentPaneVisible() {
  const pane = findCommentPane();
  if (!pane || pane.classList.contains('tt-hidden-comment')) return false;
  const r = pane.getBoundingClientRect();
  return r.width >= 180 && r.height >= 200;
}

function updateUIState() {
  const menuBtn = document.getElementById(MENU_BTN_ID);
  const commentBtn = document.getElementById(COMMENT_BTN_ID);
  const cleanZone = document.getElementById(CLEAN_ZONE_ID);
  const cleanBtn = document.getElementById(CLEAN_BTN_ID);

  const onVideo = isVideoScreen();

  if (!onVideo && cleanMode) {
    cleanMode = false;
    cleanEnteredFullscreen = false;
    hideCleanToast();
    clearCleanModeOverlays();
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  document.body?.classList.toggle('tt-clean-mode', cleanMode);

  if (menuBtn) menuBtn.classList.toggle('is-on', showMenu);
  if (commentBtn) {
    // フィード画面で実際にコメント欄が開いているかどうかに合わせて点灯状態を正確に表示
    const commentOnVisual = showComment && (isCommentPaneVisible() || /\/video\/\d+/.test(window.location.pathname));
    commentBtn.classList.toggle('is-on', commentOnVisual);
  }
  if (cleanBtn) cleanBtn.classList.toggle('is-on', cleanMode);
  if (cleanZone) cleanZone.classList.toggle('tt-hidden-ui', !onVideo);
  if (commentBtn) commentBtn.classList.toggle('tt-hidden-ui', !onVideo);

  // CleanモードON中はCSSで左上コーナーに大きめの◯ボタンを固定表示するため位置上書きをスキップ
  if (cleanMode) return;

  const leftPanelInfo = getLeftSidePanelInfo();
  const topOverlayInfo = getNativeTopOverlayInfo(leftPanelInfo);

  const menuPos = updateMenuButtonPosition(topOverlayInfo, leftPanelInfo);
  updateCleanButtonPosition(menuPos);
  updateRightControlsPosition(topOverlayInfo);
  updateSearchBarLayout(onVideo, topOverlayInfo, leftPanelInfo);
}

// 純正トップ検索バーの下端から十分な余白（+16px、最低82px）を確保したY座標を返す
function getSafeTopForNativeBar(topOverlayInfo) {
  if (!topOverlayInfo.hasNativeTop) return 14;
  const fromRect = topOverlayInfo.bottom > 0 ? topOverlayInfo.bottom + 16 : 82;
  return Math.min(112, Math.max(82, fromRect));
}

function updateMenuButtonPosition(topOverlayInfo, leftPanelInfo) {
  const menuBtn = document.getElementById(MENU_BTN_ID);
  if (!menuBtn) return { leftPx: 84, topPx: 14, rightPx: 150 };

  const vw = window.innerWidth;
  let leftPx = 84;

  if (!showMenu || topOverlayInfo.isBrowseModal) {
    leftPx = 16;
  } else if (leftPanelInfo.totalRight > 20) {
    leftPx = Math.round(leftPanelInfo.totalRight + 12);
  }

  leftPx = Math.max(16, Math.min(leftPx, Math.max(16, vw - 160)));

  let topPx = getSafeTopForNativeBar(topOverlayInfo);
  const topLeftCtrl = findTopLeftVideoControl();

  if (!topOverlayInfo.hasNativeTop && !leftPanelInfo.drawerEl && (isFollowingCardFeedPage() || topLeftCtrl)) {
    topPx = 76;
    if (topLeftCtrl) {
      const safeTop = Math.round(topLeftCtrl.bottom + 14);
      if (safeTop > topPx && safeTop <= 126) {
        topPx = safeTop;
      }
    }
  }

  menuBtn.style.left = `${leftPx}px`;
  menuBtn.style.top = `${topPx}px`;

  const mr = menuBtn.getBoundingClientRect();
  const width = mr.width > 20 ? mr.width : 66;
  return { leftPx, topPx, rightPx: Math.round(leftPx + width) };
}

// OFF時のCleanボタンをMenuの右隣（8px間隔・同じ高さ）に配置
function updateCleanButtonPosition(menuPos) {
  const cleanZone = document.getElementById(CLEAN_ZONE_ID);
  if (!cleanZone) return;

  const zoneLeft = Math.max(0, Math.round(menuPos.rightPx));
  const zoneTop = Math.max(0, Math.round(menuPos.topPx - 8));

  cleanZone.style.left = `${zoneLeft}px`;
  cleanZone.style.top = `${zoneTop}px`;
}

// Commentボタンを純正の右上ピルやコメント欄・上検索バーと重ならない位置に自動配置
function updateRightControlsPosition(topOverlayInfo) {
  const rightWrap = document.getElementById(RIGHT_WRAP_ID);
  if (!rightWrap) return;

  const vw = window.innerWidth;
  const menuBtn = document.getElementById(MENU_BTN_ID);
  const cleanBtn = document.getElementById(CLEAN_BTN_ID);
  const pane = findCommentPane();
  const paneVisible =
    showComment &&
    Boolean(pane) &&
    !pane.classList.contains('tt-hidden-comment') &&
    pane.getBoundingClientRect().width >= 180;

  let targetRight = 16;
  let targetTop = getSafeTopForNativeBar(topOverlayInfo);

  if (paneVisible) {
    const pr = pane.getBoundingClientRect();
    const wrapW = rightWrap.getBoundingClientRect().width || 96;
    if (pr.left > 0) {
      const desiredRight = Math.round(vw - pr.left + 14);
      const maxNoOverflowRight = Math.max(16, vw - wrapW - 12);
      targetRight = Math.max(16, Math.min(desiredRight, maxNoOverflowRight));
    }

    const resultingLeft = vw - targetRight - wrapW;
    const cleanRect = cleanBtn && !cleanBtn.closest('.tt-hidden-ui') ? cleanBtn.getBoundingClientRect() : null;
    const menuRect = menuBtn ? menuBtn.getBoundingClientRect() : null;
    const leftAnchor = cleanRect && cleanRect.width > 0 ? cleanRect : menuRect;

    if (leftAnchor && resultingLeft < leftAnchor.right + 8 && Math.abs(targetTop - leftAnchor.top) < 36) {
      targetTop = Math.round(leftAnchor.bottom + 10);
    }
  } else {
    const topPill = findTopRightNativePill(pane);
    if (topPill) {
      targetTop = Math.max(targetTop, Math.round(topPill.r.bottom + 12));
    }
  }

  rightWrap.style.right = `${targetRight}px`;
  rightWrap.style.top = `${targetTop}px`;
}

// 透過検索欄を左コントロール（Menu + Clean・左ドロワー・音量バー）と右側UIの間の中央に収める
function updateSearchBarLayout(onVideo, topOverlayInfo, leftPanelInfo) {
  const searchForm = document.getElementById(SEARCH_FORM_ID);
  if (!searchForm) return;

  if (!onVideo || topOverlayInfo.hasNativeTop) {
    searchForm.classList.add('tt-hidden-ui');
    return;
  }

  const menuBtn = document.getElementById(MENU_BTN_ID);
  const cleanBtn = document.getElementById(CLEAN_BTN_ID);
  const rightWrap = document.getElementById(RIGHT_WRAP_ID);
  const pane = findCommentPane();
  const topPill = findTopRightNativePill(pane);
  const activeVideo = findActiveVideo();
  const topLeftCtrl = findTopLeftVideoControl();
  const vw = window.innerWidth;

  let leftEdge = 16;

  if (leftPanelInfo.totalRight > 20) {
    leftEdge = Math.max(leftEdge, leftPanelInfo.totalRight + 12);
  }

  if (menuBtn) {
    const mr = menuBtn.getBoundingClientRect();
    if (mr.top <= 45) {
      leftEdge = Math.max(leftEdge, mr.right + 10);
    } else if (!leftPanelInfo.drawerEl) {
      leftEdge = Math.max(leftEdge, mr.left + 84);
    }
  }

  if (cleanBtn && !cleanBtn.closest('.tt-hidden-ui')) {
    const cr = cleanBtn.getBoundingClientRect();
    if (cr.width > 0 && cr.top <= 45) {
      leftEdge = Math.max(leftEdge, cr.right + 10);
    }
  }

  if (topLeftCtrl) {
    leftEdge = Math.max(leftEdge, topLeftCtrl.right + 12);
  } else if (isFollowingCardFeedPage() && activeVideo && !leftPanelInfo.drawerEl) {
    const vr = activeVideo.getBoundingClientRect();
    leftEdge = Math.max(leftEdge, vr.left + 72);
  }

  let rightEdge = vw - 16;

  if (topPill && topPill.r.top <= 45) {
    rightEdge = Math.min(rightEdge, topPill.r.left - 12);
  }

  if (rightWrap) {
    const rwRect = rightWrap.getBoundingClientRect();
    if (rwRect.width > 0 && rwRect.top <= 45) {
      rightEdge = Math.min(rightEdge, rwRect.left - 10);
    }
  }

  const paneVisible =
    showComment &&
    Boolean(pane) &&
    !pane.classList.contains('tt-hidden-comment') &&
    pane.getBoundingClientRect().width >= 180;
  if (paneVisible) {
    rightEdge = Math.min(rightEdge, pane.getBoundingClientRect().left - 12);
  }

  const freeW = rightEdge - leftEdge;
  if (freeW < 130) {
    searchForm.classList.add('tt-hidden-ui');
    return;
  }

  searchForm.classList.remove('tt-hidden-ui');
  const targetW = Math.min(300, Math.max(120, Math.round(freeW - 12)));
  const centerX = Math.round((leftEdge + rightEdge) / 2);
  searchForm.style.left = `${centerX}px`;
  searchForm.style.width = `${targetW}px`;
}

// ===== 2. 要素の検出 =====
function findActiveVideo() {
  const vh = window.innerHeight;
  const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
    const r = v.getBoundingClientRect();
    return r.width > 120 && r.height > 120 && r.bottom > vh * 0.15 && r.top < vh * 0.85;
  });

  const playing = videos.find((v) => !v.paused);
  if (playing) return playing;

  if (videos.length > 0) {
    return videos.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    })[0];
  }

  return null;
}

function climbToPaneRoot(el, maxWidth) {
  let current = el;
  while (current.parentElement) {
    const parent = current.parentElement;
    if (parent === document.body || parent === document.documentElement) break;
    if (isCustomUI(parent)) break;
    if (parent.querySelector('video')) break;

    const pRect = parent.getBoundingClientRect();
    if (pRect.width > maxWidth) break;

    current = parent;
  }
  return current;
}

function findLeftSidebar() {
  const existing = document.querySelector('.tt-hidden-sidebar');
  if (existing) {
    cachedSidebarEl = existing;
    return existing;
  }

  if (cachedSidebarEl && cachedSidebarEl.isConnected && !cachedSidebarEl.closest('.tt-hidden-comment')) {
    const r = cachedSidebarEl.getBoundingClientRect();
    if (r.width >= 48 && r.width <= 360 && r.left <= 25) {
      return cachedSidebarEl;
    }
  }
  cachedSidebarEl = null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const selectors = [
    '[data-e2e="nav-side-bar"]',
    '[class*="SideNavContainer"]',
    '[class*="DivSideNavContainer"]',
    '[class*="SideNav"]',
    'nav',
    'aside'
  ];

  for (const sel of selectors) {
    for (const el of document.querySelectorAll(sel)) {
      if (isCustomUI(el) || el.querySelector('video')) continue;
      if (el.closest('.tt-hidden-comment')) continue;

      const r = el.getBoundingClientRect();
      if (r.width >= 48 && r.width <= 360 && r.height >= vh * 0.45 && r.left <= 25 && r.right <= vw * 0.45) {
        cachedSidebarEl = climbToPaneRoot(el, 380);
        return cachedSidebarEl;
      }
    }
  }

  const fallback = Array.from(document.querySelectorAll('div, nav, aside, section')).find((el) => {
    if (isCustomUI(el) || el.querySelector('video')) return false;
    if (el.closest('.tt-hidden-comment')) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 48 && r.width <= 360 && r.height >= vh * 0.55 && r.left <= 20 && r.right <= vw * 0.45;
  });

  if (fallback) {
    cachedSidebarEl = climbToPaneRoot(fallback, 380);
    return cachedSidebarEl;
  }

  return null;
}

function findNativeSidebarCollapseButton(sidebar) {
  if (!sidebar) return null;
  const sRect = sidebar.getBoundingClientRect();
  if (sRect.width <= 120) return null;

  const buttons = Array.from(sidebar.querySelectorAll('button, [role="button"]')).filter((el) => {
    if (el.tagName === 'A' || el.closest('a')) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 16 && r.width <= 56 && r.height >= 16 && r.height <= 56;
  });

  const byLabel = buttons.find((el) => {
    const label = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('data-e2e') || ''}`;
    return /collapse|sidebar|drawer|nav|折りたた|サイドバー|閉じ/i.test(label);
  });
  if (byLabel) return byLabel;

  return (
    buttons.find((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.top >= sRect.top &&
        r.top <= sRect.top + 80 &&
        r.left >= sRect.left + sRect.width * 0.55 &&
        r.right <= sRect.right + 10 &&
        Boolean(el.querySelector('svg'))
      );
    }) || null
  );
}

// アクションバー（comment-icon / comment-count）を誤検出しない厳密なコメント欄判定
function looksLikeCommentOrDetailPane(el) {
  if (!el) return false;
  if (
    el.querySelector(
      '[data-e2e="comment-list"], [data-e2e*="comment-input"], [data-e2e*="comment-item"], [data-e2e="comment-level-1"], [data-e2e="browse-video-desc"], [data-e2e="browse-like-icon"], [data-e2e="chat-room"], [contenteditable="true"], textarea'
    )
  ) {
    return true;
  }
  return false;
}

function findCommentPane() {
  const hidden = document.querySelector('.tt-hidden-comment');
  if (hidden) return hidden;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isDetailPage =
    /\/video\/\d+/.test(window.location.pathname) || Boolean(document.querySelector('[data-e2e="browse-video"]'));

  const selectors = [
    '[data-e2e="comment-list"]',
    '[data-e2e*="comment-input"]',
    '[data-e2e*="comment-container"]',
    '[data-e2e="browse-video-desc"]',
    '[data-e2e="chat-room"]',
    '[class*="CommentDrawer" i]',
    '[class*="CommentSidebar" i]',
    '[class*="CommentContainer" i]',
    '[class*="ChatRoom" i]'
  ];

  if (isDetailPage) {
    selectors.push('[class*="DivContentContainer"]');
  }

  for (const sel of selectors) {
    for (const el of document.querySelectorAll(sel)) {
      if (isCustomUI(el) || el.querySelector('video')) continue;
      if (el.closest('.tt-hidden-sidebar')) continue;

      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left >= vw * 0.35 && r.right >= vw * 0.65) {
        const root = climbToPaneRoot(el, vw * 0.65);
        const rr = root.getBoundingClientRect();
        if (rr.width >= 240 && rr.height >= vh * 0.35) {
          return root;
        }
      }
    }
  }

  const fallback = Array.from(document.querySelectorAll('aside, section, div')).find((el) => {
    if (isCustomUI(el) || el.querySelector('video')) return false;
    if (el.closest('.tt-hidden-sidebar')) return false;
    const r = el.getBoundingClientRect();
    if (
      !(
        r.width >= 260 &&
        r.width <= vw * 0.55 &&
        r.height >= vh * 0.5 &&
        r.right >= vw - 40 &&
        r.left >= vw * 0.38
      )
    ) {
      return false;
    }
    return looksLikeCommentOrDetailPane(el);
  });

  return fallback ? climbToPaneRoot(fallback, vw * 0.65) : null;
}

function findCommentCloseButton(pane) {
  if (!pane) return null;
  const pRect = pane.getBoundingClientRect();

  const byAttr = pane.querySelector(
    '[data-e2e*="comment"][data-e2e*="close" i], button[aria-label*="閉じる"], button[aria-label*="Close" i], [role="button"][aria-label*="閉じる"], [role="button"][aria-label*="Close" i]'
  );
  if (byAttr) return byAttr.closest('button, [role="button"]') || byAttr;

  return (
    Array.from(pane.querySelectorAll('button, [role="button"]')).find((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.width >= 16 &&
        r.width <= 52 &&
        r.height >= 16 &&
        r.height <= 52 &&
        r.top >= pRect.top &&
        r.top <= pRect.top + 70 &&
        r.right >= pRect.right - 70 &&
        Boolean(el.querySelector('svg'))
      );
    }) || null
  );
}

function isElementInsideCommentPane(el, pane) {
  if (!el) return false;
  if (pane && pane.contains(el)) return true;
  return Boolean(
    el.closest(
      '[data-e2e="comment-list"], [data-e2e*="comment-input"], [class*="CommentDrawer" i], [class*="CommentSidebar" i], [class*="CommentContainer" i]'
    )
  );
}

// いいねボタンの直後に並んでいるコメントボタンをアクションバー内から取得
function findCommentBtnNextToLike(root, pane) {
  if (!root) return null;
  const likeSelectors =
    '[data-e2e="like-icon"], [data-e2e="browse-like-icon"], button[aria-label*="いいね"], button[aria-label*="Like" i]';
  for (const likeEl of root.querySelectorAll(likeSelectors)) {
    if (isCustomUI(likeEl) || isElementInsideCommentPane(likeEl, pane)) continue;
    const likeBtn = likeEl.closest('button, [role="button"]') || likeEl;
    const lr = likeBtn.getBoundingClientRect();
    if (lr.width < 12 || lr.height < 12) continue;

    let bar = likeBtn.parentElement;
    for (let i = 0; i < 3 && bar && bar !== document.body; i++) {
      const btns = Array.from(bar.querySelectorAll('button, [role="button"]')).filter((b) => {
        if (isCustomUI(b) || isElementInsideCommentPane(b, pane)) return false;
        const r = b.getBoundingClientRect();
        return r.width >= 16 && r.height >= 16;
      });
      const idx = btns.indexOf(likeBtn);
      if (idx >= 0 && btns[idx + 1]) {
        return btns[idx + 1];
      }
      bar = bar.parentElement;
    }
  }
  return null;
}

function isVisibleActionBtn(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return (
    r.width >= 14 &&
    r.height >= 14 &&
    r.bottom > 0 &&
    r.top < window.innerHeight &&
    r.right > 0 &&
    r.left < window.innerWidth
  );
}

// トップページ・フォローページ両対応の純正コメントアイコン検出
function findNativeCommentButton() {
  const video = findActiveVideo();
  const pane = findCommentPane();
  const selectors = [
    '[data-e2e="comment-icon"]',
    '[data-e2e="browse-comment-icon"]',
    '[data-e2e="comment-count"]',
    'button[aria-label*="コメント"]',
    'button[aria-label*="comment" i]',
    '[role="button"][aria-label*="コメント"]',
    '[role="button"][aria-label*="comment" i]'
  ];

  // 1. 再生中<video>の祖先コンテナ内で探す（非表示のプリロード<video>で途中終了しない）
  if (video) {
    let container = video.parentElement;
    while (container && container !== document.body) {
      const visibleVideos = Array.from(container.querySelectorAll('video')).filter((v) => {
        const r = v.getBoundingClientRect();
        return r.width > 120 && r.height > 120 && r.bottom > 0 && r.top < window.innerHeight;
      });
      if (visibleVideos.length > 1) break;

      for (const sel of selectors) {
        for (const el of container.querySelectorAll(sel)) {
          if (isCustomUI(el) || isElementInsideCommentPane(el, pane)) continue;
          const btn = el.closest('button, [role="button"]') || el;
          const label = btn.getAttribute?.('aria-label') || '';
          if (/閉じる|close|投稿|post/i.test(label)) continue;
          if (isVisibleActionBtn(btn)) return btn;
        }
      }

      const nextToLike = findCommentBtnNextToLike(container, pane);
      if (nextToLike && isVisibleActionBtn(nextToLike)) {
        return nextToLike;
      }

      container = container.parentElement;
    }
  }

  // 2. フォールバック：トップページ等でアクションバーが<video>と別レイヤーにある場合、
  //    画面内の可視コメントボタンから再生中動画に最も近いものを選択
  const candidates = [];
  const seen = new Set();

  for (const sel of selectors) {
    for (const el of document.querySelectorAll(sel)) {
      if (isCustomUI(el) || isElementInsideCommentPane(el, pane)) continue;
      const btn = el.closest('button, [role="button"]') || el;
      if (seen.has(btn)) continue;
      const label = btn.getAttribute?.('aria-label') || '';
      if (/閉じる|close|投稿|post/i.test(label)) continue;
      if (!isVisibleActionBtn(btn)) continue;
      seen.add(btn);
      candidates.push(btn);
    }
  }

  if (candidates.length === 0) {
    const nextToLike = findCommentBtnNextToLike(document.body, pane);
    if (nextToLike && isVisibleActionBtn(nextToLike)) {
      candidates.push(nextToLike);
    }
  }

  if (candidates.length === 0) return null;
  if (candidates.length === 1 || !video) return candidates[0];

  const vr = video.getBoundingClientRect();
  const targetY = vr.top + vr.height * 0.6;
  candidates.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    const da = Math.abs(ra.top + ra.height / 2 - targetY);
    const db = Math.abs(rb.top + rb.height / 2 - targetY);
    return da - db;
  });

  return candidates[0];
}

// ユーザーがTikTok純正のコメントアイコンボタンをクリックしたか判定
function detectNativeCommentButtonFromTarget(target) {
  if (!target || target.nodeType !== 1 || isCustomUI(target)) return null;
  const pane = findCommentPane();
  if (isElementInsideCommentPane(target, pane)) return null;

  const iconMatch = target.closest(
    '[data-e2e="comment-icon"], [data-e2e="browse-comment-icon"], [data-e2e="comment-count"]'
  );
  if (iconMatch) {
    return iconMatch.closest('button, [role="button"]') || iconMatch;
  }

  const btn = target.closest('button, [role="button"]');
  if (!btn || isCustomUI(btn) || isElementInsideCommentPane(btn, pane)) return null;

  if (btn.querySelector('[data-e2e="comment-icon"], [data-e2e="browse-comment-icon"], [data-e2e="comment-count"]')) {
    return btn;
  }

  const label = btn.getAttribute('aria-label') || '';
  if (/コメント|comment/i.test(label) && !/閉じる|close|投稿|post|いいね|like/i.test(label)) {
    return btn;
  }

  // いいねボタンの直後のボタンか確認
  const likeBtn = btn.parentElement?.querySelector(
    '[data-e2e="like-icon"], [data-e2e="browse-like-icon"], button[aria-label*="いいね"], button[aria-label*="Like" i]'
  );
  if (likeBtn) {
    const nextBtn = findCommentBtnNextToLike(btn.parentElement.parentElement || btn.parentElement, pane);
    if (nextBtn === btn) return btn;
  }

  return null;
}

// ===== 3. アプリ風オーバーレイ（詳細画面のコメント非表示中） =====
function extractCountText(btn, fallbackSelector, pane) {
  if (btn) {
    const strong = btn.querySelector('strong');
    if (strong?.textContent?.trim()) return strong.textContent.trim();

    const next = btn.nextElementSibling;
    if (next && next.textContent.trim().length <= 10 && /\d/.test(next.textContent)) {
      return next.textContent.trim();
    }

    const txt = btn.textContent.trim();
    if (txt && txt.length <= 10 && /\d/.test(txt)) return txt;
  }

  if (fallbackSelector && pane) {
    const el = pane.querySelector(fallbackSelector);
    if (el?.textContent?.trim()) return el.textContent.trim();
  }

  return '';
}

function isActionActive(btn, kind) {
  if (!btn) return false;
  if (btn.getAttribute('aria-pressed') === 'true') return true;

  const nodes = [btn, ...btn.querySelectorAll('svg, path, span')];
  for (const node of nodes) {
    const fillAttr = (node.getAttribute?.('fill') || '').toLowerCase();
    const cs = window.getComputedStyle(node);
    const colors = [fillAttr, cs.color, cs.fill];

    for (const c of colors) {
      if (!c) continue;
      if (kind === 'like') {
        if (c.includes('fe2c55') || c.includes('ff3b5c')) return true;
        const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
        if (m && Number(m[1]) > 200 && Number(m[2]) < 95 && Number(m[3]) < 120) return true;
      } else if (kind === 'bookmark') {
        if (c.includes('face15') || c.includes('ffd400') || c.includes('f5b400')) return true;
        const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
        if (m && Number(m[1]) > 200 && Number(m[2]) > 150 && Number(m[3]) < 90) return true;
      }
    }
  }
  return false;
}

function getPaneActions(pane) {
  if (!pane) return {};

  const likeBtn =
    pane
      .querySelector(
        '[data-e2e="browse-like-icon"], [data-e2e="like-icon"], button[aria-label*="いいね"], button[aria-label*="Like" i]'
      )
      ?.closest('button, [role="button"]') || null;

  const commentBtn =
    pane
      .querySelector(
        '[data-e2e="browse-comment-icon"], [data-e2e="comment-icon"], button[aria-label*="コメント"], button[aria-label*="Comment" i]'
      )
      ?.closest('button, [role="button"]') || null;

  let bookmarkBtn =
    pane
      .querySelector(
        '[data-e2e="browse-save-icon"], [data-e2e="save-icon"], [data-e2e="collect-icon"], [data-e2e="undefined-icon"], button[aria-label*="お気に入り"], button[aria-label*="ブックマーク"], button[aria-label*="Favorite" i], button[aria-label*="Bookmark" i], button[aria-label*="Save" i]'
      )
      ?.closest('button, [role="button"]') || null;

  let shareBtn =
    pane
      .querySelector(
        '[data-e2e="browse-share-icon"], [data-e2e="share-btn"], [data-e2e="share-icon"], button[aria-label*="シェア"], button[aria-label*="共有"], button[aria-label*="Share" i]'
      )
      ?.closest('button, [role="button"]') || null;

  if ((!bookmarkBtn || !shareBtn) && likeBtn && commentBtn) {
    let bar = likeBtn.parentElement;
    for (let i = 0; i < 4 && bar && bar !== pane; i++) {
      if (bar.contains(commentBtn)) {
        const btns = Array.from(bar.querySelectorAll('button, [role="button"]')).filter(
          (b) => !b.closest('[data-e2e="comment-list"]')
        );
        const cIdx = btns.indexOf(commentBtn);
        if (!bookmarkBtn && cIdx >= 0 && btns[cIdx + 1]) {
          bookmarkBtn = btns[cIdx + 1];
        }
        if (!shareBtn && cIdx >= 0 && btns[cIdx + 2]) {
          shareBtn = btns[cIdx + 2];
        }
        break;
      }
      bar = bar.parentElement;
    }
  }

  return { likeBtn, commentBtn, bookmarkBtn, shareBtn };
}

function isFeedCardVideo(video) {
  if (!video) return false;
  let cur = video.parentElement;
  while (cur && cur !== document.body) {
    if (cur.querySelectorAll('video').length > 1) break;
    if (cur.querySelector('[data-e2e="like-icon"]') && cur.querySelector('[data-e2e="comment-icon"]')) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function syncAppOverlay() {
  const overlay = document.getElementById(APP_OVERLAY_ID);
  if (!overlay) return;

  if (cleanMode) {
    if (!overlay.classList.contains('tt-hidden-ui')) {
      overlay.classList.add('tt-hidden-ui');
    }
    return;
  }

  const video = findActiveVideo();
  const pane = findCommentPane();

  const hasDetailMeta =
    Boolean(pane) &&
    (Boolean(
      pane.querySelector(
        '[data-e2e="browse-video-desc"], [data-e2e="browse-like-icon"], [data-e2e="browse-username"], [data-e2e="browser-nickname"]'
      )
    ) ||
      /\/video\/\d+/.test(window.location.pathname) ||
      hasNativeTopOverlayBar());

  const shouldShow = isVideoScreen() && !showComment && Boolean(video) && hasDetailMeta && !isFeedCardVideo(video);

  if (!shouldShow) {
    if (!overlay.classList.contains('tt-hidden-ui')) {
      overlay.classList.add('tt-hidden-ui');
    }
    return;
  }

  const currentKey = `${window.location.pathname}|${video.currentSrc || video.src || ''}`;
  if (currentKey !== lastVideoKey) {
    lastVideoKey = currentKey;
    isDescExpanded = false;
    overlay.querySelector('[data-role="desc"]')?.classList.remove('is-expanded');
  }

  const vr = video.getBoundingClientRect();
  const minW = Math.min(window.innerWidth, 420);
  const boxW = Math.max(vr.width, minW);
  const centerX = vr.left + vr.width / 2;
  const left = Math.max(0, Math.min(window.innerWidth - boxW, Math.round(centerX - boxW / 2)));
  const top = Math.max(0, Math.round(vr.top));
  const height = Math.min(window.innerHeight - top, Math.round(vr.height));

  overlay.style.left = `${left}px`;
  overlay.style.top = `${top}px`;
  overlay.style.width = `${Math.round(boxW)}px`;
  overlay.style.height = `${height}px`;
  overlay.classList.remove('tt-hidden-ui');

  const authorEl = overlay.querySelector('[data-role="author"]');
  const descEl = overlay.querySelector('[data-role="desc"]');
  const musicEl = overlay.querySelector('[data-role="music"]');

  const nickname = pane.querySelector('[data-e2e="browser-nickname"]')?.textContent?.trim();
  const username = pane.querySelector('[data-e2e="browse-username"]')?.textContent?.trim();
  const authorText = nickname || (username ? `@${username.replace(/^@/, '')}` : '');

  const descNode = pane.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"], [data-e2e="new-desc-span"]');
  const descText = descNode?.textContent?.trim() || '';

  const musicNode = pane.querySelector('[data-e2e="browse-music"], [data-e2e="video-music"], a[href*="/music/"]');
  const rawMusic = musicNode?.textContent?.trim() || '';
  const musicText = rawMusic ? `♪ ${rawMusic.replace(/^♪\s*/, '')}` : '';

  if (authorEl.textContent !== authorText) authorEl.textContent = authorText;
  if (descEl.textContent !== descText) descEl.textContent = descText;
  if (musicEl.textContent !== musicText) musicEl.textContent = musicText;

  const { likeBtn, commentBtn, bookmarkBtn, shareBtn } = getPaneActions(pane);

  const likeCount = extractCountText(likeBtn, '[data-e2e="browse-like-count"], [data-e2e="like-count"]', pane);
  const commentCount = extractCountText(commentBtn, '[data-e2e="browse-comment-count"], [data-e2e="comment-count"]', pane);
  const bookmarkCount = extractCountText(
    bookmarkBtn,
    '[data-e2e="undefined-count"], [data-e2e="browse-save-count"], [data-e2e="save-count"]',
    pane
  );
  const shareCount = extractCountText(shareBtn, '[data-e2e="share-count"]', pane) || 'Copy';

  const likeWrap = overlay.querySelector('[data-action="like"]');
  const bookmarkWrap = overlay.querySelector('[data-action="bookmark"]');
  const shareWrap = overlay.querySelector('[data-action="share"]');

  likeWrap.classList.toggle('is-liked', isActionActive(likeBtn, 'like'));
  bookmarkWrap.classList.toggle('is-saved', isActionActive(bookmarkBtn, 'bookmark'));

  const setCount = (key, val) => {
    const el = overlay.querySelector(`[data-count="${key}"]`);
    if (el && el.textContent !== val) el.textContent = val;
  };

  setCount('like', likeCount);
  setCount('comment', commentCount);
  setCount('bookmark', bookmarkCount);
  if (!shareWrap.classList.contains('is-copied') && !shareWrap.classList.contains('is-copy-error')) {
    setCount('share', shareCount);
  }
}

// ===== 4. レイアウト同期処理 =====
function expandVideoAround(pane, video) {
  const parent = pane?.parentElement;
  if (!parent) return;

  if (window.getComputedStyle(parent).display.includes('grid')) {
    parent.classList.add('tt-expanded-parent-grid');
  }

  if (video && parent.contains(video)) {
    for (const child of Array.from(parent.children)) {
      if (child !== pane && (child === video || child.contains(video))) {
        child.classList.add('tt-expanded-video-col');
      }
    }
  }
}

function syncLeftMenu() {
  const effectiveShowMenu = showMenu && !cleanMode;
  const sidebar = findLeftSidebar();
  const video = findActiveVideo();

  if (!sidebar) return;

  if (effectiveShowMenu) {
    if (sidebar.classList.contains('tt-hidden-sidebar')) {
      sidebar.classList.remove('tt-hidden-sidebar');
    }
    document.querySelectorAll('.tt-no-left-margin').forEach((el) => el.classList.remove('tt-no-left-margin'));
    document.querySelectorAll('.tt-no-left-padding').forEach((el) => el.classList.remove('tt-no-left-padding'));

    const r = sidebar.getBoundingClientRect();
    if (shouldAutoCollapseMenu && r.width > 120 && Date.now() - lastCollapseClickAt > 1200) {
      const collapseBtn = findNativeSidebarCollapseButton(sidebar);
      if (collapseBtn) {
        lastCollapseClickAt = Date.now();
        shouldAutoCollapseMenu = false;
        programmaticClick(collapseBtn);
        setTimeout(() => {
          syncFeedVideoFit();
          syncAppOverlay();
          updateUIState();
        }, 250);
      }
    }
  } else {
    if (!sidebar.classList.contains('tt-hidden-sidebar')) {
      sidebar.classList.add('tt-hidden-sidebar');
    }

    if (video) {
      let el = video.parentElement;
      while (el && el !== document.body && el !== document.documentElement) {
        if (!el.classList.contains('tt-no-left-margin') && !el.classList.contains('tt-no-left-padding')) {
          const cs = window.getComputedStyle(el);
          const ml = parseFloat(cs.marginLeft) || 0;
          const mr = parseFloat(cs.marginRight) || 0;
          const pl = parseFloat(cs.paddingLeft) || 0;
          const pr = parseFloat(cs.paddingRight) || 0;
          if (ml >= 45 && ml <= 360 && mr < 40) el.classList.add('tt-no-left-margin');
          if (pl >= 45 && pl <= 360 && pr < 40) el.classList.add('tt-no-left-padding');
        }
        el = el.parentElement;
      }
    }
  }
}

function syncCommentPane(userTriggered = false) {
  if (!isVideoScreen()) return;

  const effectiveShowComment = showComment && !cleanMode;
  const video = findActiveVideo();

  if (effectiveShowComment) {
    document.querySelectorAll('.tt-hidden-comment').forEach((el) => el.classList.remove('tt-hidden-comment'));
    document.querySelectorAll('.tt-expanded-parent-grid').forEach((el) => el.classList.remove('tt-expanded-parent-grid'));
    document.querySelectorAll('.tt-expanded-video-col').forEach((el) => el.classList.remove('tt-expanded-video-col'));

    if (userTriggered) {
      const pane = findCommentPane();
      const visible = pane && pane.getBoundingClientRect().width >= 200;
      if (!visible) {
        const nativeBtn = findNativeCommentButton();
        if (nativeBtn) {
          programmaticClick(nativeBtn);
        }
      }
    }
  } else {
    const pane = findCommentPane();
    if (pane && !pane.classList.contains('tt-hidden-comment')) {
      if (userTriggered && !cleanMode && !hasNativeTopOverlayBar()) {
        const closeBtn = findCommentCloseButton(pane);
        if (closeBtn) {
          programmaticClick(closeBtn);
          setTimeout(() => {
            if (!showComment) {
              const stillThere = findCommentPane();
              if (stillThere && stillThere.getBoundingClientRect().width >= 200) {
                stillThere.classList.add('tt-hidden-comment');
                expandVideoAround(stillThere, findActiveVideo());
              }
              syncFeedVideoFit();
              syncAppOverlay();
              updateUIState();
            }
          }, 120);
          return;
        }
      }

      pane.classList.add('tt-hidden-comment');
      expandVideoAround(pane, video);
    }
  }
}

function clearCleanModeOverlays() {
  if (!hasCleanHideApplied) return;
  document.querySelectorAll('.tt-clean-hide').forEach((el) => el.classList.remove('tt-clean-hide'));
  hasCleanHideApplied = false;
}

function hasVisibleUIContent(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  if (
    ['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SVG', 'IMG', 'PICTURE', 'CANVAS', 'HEADER', 'NAV', 'ASIDE', 'FOOTER', 'FORM'].includes(
      tag
    )
  ) {
    return true;
  }
  if (el.textContent && el.textContent.trim().length > 0) return true;
  if (el.querySelector('button, a, input, textarea, svg, img, picture, canvas, [role="button"], [role="slider"]')) {
    return true;
  }
  const cs = window.getComputedStyle(el);
  if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
  const bg = cs.backgroundColor || '';
  if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return true;
  return false;
}

function isScrollableFeedList(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  const cs = window.getComputedStyle(el);
  const oy = cs.overflowY || '';
  const hasOverflowScroll = oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  const hasSnap = cs.scrollSnapType && cs.scrollSnapType !== 'none';
  if (hasSnap) return true;
  if (hasOverflowScroll && el.scrollHeight > el.clientHeight + 80) return true;
  return false;
}

function findFeedScrollContext(video) {
  if (!video) return { scrollContainer: null, itemEl: null };

  let cur = video;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const parent = cur.parentElement;
    if (!parent) break;

    if (isScrollableFeedList(parent)) {
      // parent がスクロールコンテナなので、その直下の cur（またはその直下の item）が動画1本分のスロット
      return { scrollContainer: parent, itemEl: cur };
    }

    cur = parent;
  }

  // ドキュメント自体がスクロールするページ（フォロー中フィード等）
  const se = document.scrollingElement || document.documentElement;
  if (se && se.scrollHeight > se.clientHeight + 80) {
    let item = video.closest('article, [data-e2e="recommend-list-item-container"], [data-scroll-index]');
    if (!item) {
      let el = video.parentElement;
      while (el && el !== document.body) {
        if (el.querySelectorAll('video').length > 1) break;
        item = el;
        el = el.parentElement;
      }
    }
    return { scrollContainer: se, itemEl: item };
  }

  return { scrollContainer: null, itemEl: null };
}

function captureCurrentVideoAnchor() {
  const video = findActiveVideo();
  if (!video) return null;

  const { scrollContainer, itemEl } = findFeedScrollContext(video);
  const wasPlaying = !video.paused;

  return {
    video,
    itemEl: itemEl || video,
    scrollContainer,
    wasPlaying,
    createdAt: Date.now()
  };
}

function applyVideoAnchorRestore(anchor) {
  if (!anchor || !anchor.video || !anchor.video.isConnected) return;

  const target = anchor.itemEl && anchor.itemEl.isConnected ? anchor.itemEl : anchor.video;
  const sc = anchor.scrollContainer && anchor.scrollContainer.isConnected ? anchor.scrollContainer : null;

  if (sc) {
    const targetRect = target.getBoundingClientRect();
    const isDocScroller = sc === document.scrollingElement || sc === document.documentElement || sc === document.body;
    const viewTop = isDocScroller ? 0 : sc.getBoundingClientRect().top;
    const viewHeight = isDocScroller ? window.innerHeight : sc.clientHeight;

    // ターゲット要素の中心と表示領域の中心の差分だけ瞬時にスクロール補正
    const targetCenter = targetRect.top + targetRect.height / 2;
    const viewCenter = viewTop + viewHeight / 2;
    const delta = Math.round(targetCenter - viewCenter);

    if (Math.abs(delta) > 2) {
      sc.scrollTop += delta;
    }
  } else {
    try {
      target.scrollIntoView({ behavior: 'instant', block: 'center' });
    } catch {
      target.scrollIntoView(true);
    }
  }

  // 元々再生中だった動画が一瞬画面外扱いになって停止した場合は再生を復帰
  if (anchor.wasPlaying && anchor.video.paused) {
    anchor.video.play().catch(() => {});
  }
}

function beginVideoPositionGuard(anchor) {
  if (!anchor) return;

  // 既存のガードがあればクリア
  if (pendingScrollRestore?.scrollContainer?.isConnected) {
    pendingScrollRestore.scrollContainer.classList.remove('tt-no-scroll-snap');
  }
  clearTimeout(restoreReleaseTimer);

  pendingScrollRestore = anchor;

  if (anchor.scrollContainer && anchor.scrollContainer.isConnected) {
    anchor.scrollContainer.classList.add('tt-no-scroll-snap');
  }

  const runRestore = () => {
    if (pendingScrollRestore !== anchor) return;
    applyVideoAnchorRestore(anchor);
  };

  requestAnimationFrame(runRestore);
  setTimeout(runRestore, 60);
  setTimeout(runRestore, 160);
  setTimeout(runRestore, 300);

  restoreReleaseTimer = setTimeout(() => {
    if (pendingScrollRestore !== anchor) return;
    applyVideoAnchorRestore(anchor);
    if (anchor.scrollContainer && anchor.scrollContainer.isConnected) {
      anchor.scrollContainer.classList.remove('tt-no-scroll-snap');
    }
    pendingScrollRestore = null;
  }, 460);
}

// CleanモードON時：再生中動画以外のすべてのTikTok純正UIオーバーレイを非表示化
function syncCleanModeOverlays() {
  if (!cleanMode || !isVideoScreen()) {
    clearCleanModeOverlays();
    return;
  }

  const video =
    pendingScrollRestore?.video && pendingScrollRestore.video.isConnected
      ? pendingScrollRestore.video
      : findActiveVideo();
  if (!video) return;

  const vh = window.innerHeight;
  const cleanZone = document.getElementById(CLEAN_ZONE_ID);

  clearCleanModeOverlays();

  let cur = video;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const parent = cur.parentElement;
    if (!parent) break;

    // フィードのスクロールコンテナ直下（＝前後の動画スロット一覧）は絶対に非表示化しない
    if (isScrollableFeedList(parent)) {
      cur = parent;
      continue;
    }

    for (const sib of Array.from(parent.children)) {
      if (sib === cur) continue;
      if (sib === cleanZone || (cleanZone && sib.contains(cleanZone))) continue;
      if (isCustomUI(sib)) continue;

      if (sib.querySelector('video') || sib.tagName === 'ARTICLE') continue;
      if (sib.matches?.('[data-e2e="recommend-list-item-container"], [data-scroll-index]')) continue;

      const sr = sib.getBoundingClientRect();
      if (sr.bottom <= -10 || sr.top >= vh + 10) continue;

      if (hasVisibleUIContent(sib)) {
        sib.classList.add('tt-clean-hide');
        hasCleanHideApplied = true;
      }
    }

    cur = parent;
  }
}

function clearFeedLayoutOverrides() {
  if (!hasFeedFitApplied) return;
  const classes = [
    'tt-fit-feed-ancestor',
    'tt-fit-feed-item',
    'tt-fit-video-wrap',
    'tt-fit-video-inner',
    'tt-fit-video',
    'tt-overlay-actions',
    'tt-float-nav-arrows',
    'tt-float-top-pill',
    'tt-hide-poster',
    'tt-no-bg-image',
    'tt-no-right-margin',
    'tt-no-right-padding'
  ];
  for (const cls of classes) {
    document.querySelectorAll(`.${cls}`).forEach((el) => {
      if (cls === 'tt-fit-video-wrap') {
        el.style.removeProperty('--tt-video-w');
      }
      el.classList.remove(cls);
    });
  }
  hasFeedFitApplied = false;
}

// 動画カード背後のカバー静止画（上下の帯に映り込むサムネイル）を非表示にする
function hideVideoCardPosters(videoCard) {
  if (!videoCard) return;

  const mediaEls = videoCard.querySelectorAll('img, picture, canvas');
  for (const el of mediaEls) {
    if (el.closest('.tt-overlay-actions') || el.closest('a[href^="/@"]') || el.closest('button')) {
      continue;
    }
    const r = el.getBoundingClientRect();
    const isLarge = r.width > 80 || r.height > 80 || (el.naturalWidth || 0) > 120;
    if (el.tagName === 'PICTURE' || el.tagName === 'CANVAS' || isLarge) {
      el.classList.add('tt-hide-poster');
    }
  }

  for (const el of videoCard.querySelectorAll('div, span')) {
    if (el.closest('.tt-overlay-actions')) continue;
    const inlineBg = el.style?.backgroundImage || '';
    if (inlineBg.includes('url(')) {
      el.classList.add('tt-no-bg-image');
      continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width > 100 && r.height > 100) {
      const bg = window.getComputedStyle(el).backgroundImage || '';
      if (bg.includes('url(')) {
        el.classList.add('tt-no-bg-image');
      }
    }
  }
}

// フォロー中フィードで親カラムや右側矢印カラムが動画幅を狭めている制約を解除
function unlockFeedAncestorsWidth(itemRow, sidebar, commentPane) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const effectiveShowComment = showComment && !cleanMode;
  const commentVisible =
    effectiveShowComment &&
    commentPane &&
    !commentPane.classList.contains('tt-hidden-comment') &&
    commentPane.getBoundingClientRect().width >= 180;

  let anc = itemRow.parentElement;
  while (anc && anc !== document.body && anc !== document.documentElement) {
    const containsSidebar = Boolean(sidebar && anc.contains(sidebar));
    const containsComment = Boolean(commentPane && anc.contains(commentPane));

    if (!containsSidebar && !containsComment) {
      anc.classList.add('tt-fit-feed-ancestor');

      const parent = anc.parentElement;
      if (parent && parent !== document.body) {
        for (const sib of Array.from(parent.children)) {
          if (sib === anc || sib === sidebar || sib === commentPane || isCustomUI(sib)) continue;
          if (sib.querySelector('video') || sib.querySelector('[data-e2e*="comment"], input, textarea')) continue;

          const sr = sib.getBoundingClientRect();
          if (sr.left < vw * 0.65) continue;

          const hasImgOrLink = Boolean(sib.querySelector('img, a[href]'));
          const btns = sib.querySelectorAll('button, [role="button"]');

          // 1. 画面上部のプロフィール・アプリピルは「上のまま」フロート化
          if (sr.top <= 80 && sr.height <= 85 && sr.width >= 40 && sr.width <= 260 && (hasImgOrLink || btns.length > 0)) {
            sib.classList.remove('tt-float-nav-arrows');
            const pos = window.getComputedStyle(sib).position;
            if (pos !== 'fixed' && pos !== 'absolute') {
              sib.classList.add('tt-float-top-pill');
            }
            continue;
          }

          // 2. 画面中央付近の^/vスクロール矢印のみを中央フロート化
          if (
            !hasImgOrLink &&
            btns.length >= 1 &&
            btns.length <= 3 &&
            sr.width >= 28 &&
            sr.width <= 96 &&
            sr.height >= 40 &&
            sr.height <= 200 &&
            sr.top >= vh * 0.2 &&
            sr.bottom <= vh * 0.85
          ) {
            sib.classList.add('tt-float-nav-arrows');
          }
        }
      }
    } else if (!commentVisible) {
      const cs = window.getComputedStyle(anc);
      const mr = parseFloat(cs.marginRight) || 0;
      const pr = parseFloat(cs.paddingRight) || 0;
      if (mr >= 24 && mr <= 200) anc.classList.add('tt-no-right-margin');
      if (pr >= 24 && pr <= 200) anc.classList.add('tt-no-right-padding');
    }

    anc = anc.parentElement;
  }
}

// フォロー中・友達フィードのみ余白・静止画補正を適用
function syncFeedVideoFit() {
  if (!isVideoScreen() || !isFollowingCardFeedPage()) {
    clearFeedLayoutOverrides();
    return;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const effectiveShowMenu = showMenu && !cleanMode;
  const effectiveShowComment = showComment && !cleanMode;

  const sidebar = findLeftSidebar();
  const sidebarW =
    effectiveShowMenu && sidebar && !sidebar.classList.contains('tt-hidden-sidebar')
      ? sidebar.getBoundingClientRect().width
      : 0;

  const commentPane = effectiveShowComment ? findCommentPane() : null;
  const commentW =
    effectiveShowComment && commentPane && !commentPane.classList.contains('tt-hidden-comment')
      ? commentPane.getBoundingClientRect().width
      : 0;

  const availW = Math.max(240, vw - sidebarW - commentW);

  if (commentW >= 180) {
    document.querySelectorAll('.tt-no-right-margin').forEach((el) => el.classList.remove('tt-no-right-margin'));
    document.querySelectorAll('.tt-no-right-padding').forEach((el) => el.classList.remove('tt-no-right-padding'));
  }

  const videos = Array.from(document.querySelectorAll('video'));
  let foundFeedCard = false;

  for (const video of videos) {
    if (!video.dataset.ttFitBound) {
      video.dataset.ttFitBound = '1';
      video.addEventListener('loadedmetadata', () => {
        if (isFollowingCardFeedPage()) {
          syncFeedVideoFit();
        }
      });
    }

    let itemRow = null;
    let cur = video.parentElement;
    while (cur && cur !== document.body) {
      if (cur.querySelectorAll('video').length > 1) break;
      const hasFeedActions = cur.querySelector('[data-e2e="like-icon"], [data-e2e="comment-icon"]');
      if (hasFeedActions) {
        itemRow = cur;
        break;
      }
      cur = cur.parentElement;
    }

    if (!itemRow) continue;
    foundFeedCard = true;
    hasFeedFitApplied = true;

    let videoCard = null;
    for (const child of Array.from(itemRow.children)) {
      if (child === video || child.contains(video)) {
        videoCard = child;
      } else if (child.querySelector('[data-e2e="like-icon"], [data-e2e="comment-icon"]')) {
        child.classList.add('tt-overlay-actions');
      }
    }

    if (!videoCard) continue;

    unlockFeedAncestorsWidth(itemRow, sidebar, commentPane);

    itemRow.classList.add('tt-fit-feed-item');
    if (itemRow.parentElement && itemRow.parentElement.tagName === 'ARTICLE') {
      itemRow.parentElement.classList.add('tt-fit-feed-item');
    }

    videoCard.classList.add('tt-fit-video-wrap');
    video.classList.add('tt-fit-video');

    let inner = video.parentElement;
    while (inner && inner !== videoCard) {
      inner.classList.add('tt-fit-video-inner');
      inner = inner.parentElement;
    }

    hideVideoCardPosters(videoCard);

    const ratio =
      video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 9 / 16;
    const targetW = Math.min(availW, Math.round(vh * ratio));
    videoCard.style.setProperty('--tt-video-w', `${targetW}px`);
  }

  if (!foundFeedCard) {
    clearFeedLayoutOverrides();
  }
}

// ===== 5. トグル操作と監視 =====
function syncAll() {
  ensureUI();
  syncLeftMenu();
  syncCommentPane(false);
  syncFeedVideoFit();
  syncCleanModeOverlays();
  syncAppOverlay();
  updateUIState();
}

function toggleMenu() {
  showMenu = !showMenu;
  saveBoolPref(STORAGE_KEY_MENU, showMenu);
  if (showMenu) shouldAutoCollapseMenu = true;
  syncLeftMenu();
  syncFeedVideoFit();
  syncCleanModeOverlays();
  syncAppOverlay();
  updateUIState();
  window.dispatchEvent(new Event('resize'));
}

function toggleComment() {
  const currentlyVisible = isCommentPaneVisible();
  const hasHiddenPane = Boolean(document.querySelector('.tt-hidden-comment'));

  // フィード画面等で「設定上はONだが実際には閉じている」場合に空振りせず1クリックで開く
  if (showComment && !currentlyVisible && !hasHiddenPane) {
    showComment = true;
  } else {
    showComment = !showComment;
  }

  saveBoolPref(STORAGE_KEY_COMMENT, showComment);
  syncCommentPane(true);
  syncCleanModeOverlays();
  syncAppOverlay();
  updateUIState();
  setTimeout(() => {
    syncFeedVideoFit();
    syncCleanModeOverlays();
    syncAppOverlay();
    updateUIState();
    window.dispatchEvent(new Event('resize'));
  }, 160);
  setTimeout(() => {
    syncFeedVideoFit();
    syncCleanModeOverlays();
    syncAppOverlay();
    updateUIState();
  }, 380);
}

function toggleCleanMode() {
  // 全画面化・解除の直前に、現在視聴中の動画位置をロックして記録
  const anchor = captureCurrentVideoAnchor();
  beginVideoPositionGuard(anchor);

  cleanMode = !cleanMode;

  if (cleanMode) {
    showCleanToast();
    if (!document.fullscreenElement && document.documentElement?.requestFullscreen) {
      document.documentElement
        .requestFullscreen()
        .then(() => {
          if (cleanMode) cleanEnteredFullscreen = true;
          if (anchor) applyVideoAnchorRestore(anchor);
        })
        .catch(() => {
          cleanEnteredFullscreen = false;
        });
    }
  } else {
    hideCleanToast();
    cleanEnteredFullscreen = false;
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen()
        .then(() => {
          if (anchor) applyVideoAnchorRestore(anchor);
        })
        .catch(() => {});
    }
  }

  syncLeftMenu();
  syncCommentPane(false);
  syncFeedVideoFit();
  syncCleanModeOverlays();
  syncAppOverlay();
  updateUIState();

  setTimeout(() => {
    if (anchor) applyVideoAnchorRestore(anchor);
    syncFeedVideoFit();
    syncCleanModeOverlays();
    syncAppOverlay();
    updateUIState();
  }, 180);
}

// Escキー等でブラウザ全画面を終了したときもCleanモードを自動解除し、視聴中動画の位置を維持する
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) {
    if (cleanMode) {
      cleanEnteredFullscreen = true;
      if (pendingScrollRestore) {
        applyVideoAnchorRestore(pendingScrollRestore);
      }
      setTimeout(() => {
        if (pendingScrollRestore) {
          applyVideoAnchorRestore(pendingScrollRestore);
        }
        syncFeedVideoFit();
        syncCleanModeOverlays();
      }, 120);
    }
  } else if (cleanMode && cleanEnteredFullscreen) {
    const anchor = captureCurrentVideoAnchor();
    cleanEnteredFullscreen = false;
    cleanMode = false;
    hideCleanToast();
    beginVideoPositionGuard(anchor);
    syncAll();
  } else {
    if (pendingScrollRestore) {
      applyVideoAnchorRestore(pendingScrollRestore);
    }
    cleanEnteredFullscreen = false;
  }
});

// TikTok純正のコメントアイコン・コメント欄閉じるボタン・サイドバー操作を検知して拡張機能の状態と同期
document.addEventListener(
  'click',
  (e) => {
    if (isProgrammaticClick) return;
    if (isCustomUI(e.target)) return;

    // 1. 純正コメントアイコンを押したときの連動（フォロー中ページ等で即座に再非表示になるのを防止）
    const nativeCommentBtn = detectNativeCommentButtonFromTarget(e.target);
    if (nativeCommentBtn) {
      const hiddenPane = document.querySelector('.tt-hidden-comment');
      if (hiddenPane) {
        // DOM上は既に開いていてCSSで隠しているだけの場合：TikTok側の閉じる誤爆を防ぎ、そのまま再表示
        e.preventDefault();
        e.stopPropagation();
        showComment = true;
        saveBoolPref(STORAGE_KEY_COMMENT, true);
        syncCommentPane(false);
        syncFeedVideoFit();
        syncAppOverlay();
        updateUIState();
        window.dispatchEvent(new Event('resize'));
        return;
      }

      if (!isCommentPaneVisible()) {
        // 今閉じている状態から純正ボタンで開く：拡張機能側もONにしてMutationObserverの打ち消しを防ぐ
        showComment = true;
        saveBoolPref(STORAGE_KEY_COMMENT, true);
        setTimeout(() => {
          syncFeedVideoFit();
          syncAppOverlay();
          updateUIState();
        }, 180);
        setTimeout(() => {
          syncFeedVideoFit();
          syncAppOverlay();
          updateUIState();
        }, 420);
      } else {
        // 今開いている状態から純正ボタンを再度押して閉じる場合：閉じた後にOFFへ同期
        setTimeout(() => {
          if (!isCommentPaneVisible()) {
            showComment = false;
            saveBoolPref(STORAGE_KEY_COMMENT, false);
          }
          syncFeedVideoFit();
          syncAppOverlay();
          updateUIState();
        }, 220);
      }
      return;
    }

    // 2. 純正コメント欄内の閉じる(×)ボタンを押したときの連動
    const pane = findCommentPane();
    if (pane && !pane.classList.contains('tt-hidden-comment') && pane.contains(e.target)) {
      const closeBtn = findCommentCloseButton(pane);
      if (closeBtn && (closeBtn === e.target || closeBtn.contains(e.target))) {
        showComment = false;
        saveBoolPref(STORAGE_KEY_COMMENT, false);
        setTimeout(() => {
          syncFeedVideoFit();
          syncAppOverlay();
          updateUIState();
        }, 180);
        return;
      }
    }

    // 3. サイドバーアイコン押下によるドロワー開閉アニメーションに即座に追従
    if (e.clientX <= 460) {
      setTimeout(updateUIState, 80);
      setTimeout(updateUIState, 220);
      setTimeout(updateUIState, 420);
    }
  },
  true
);

syncAll();

let debounceTimer = null;
function scheduleSync(delay = 220) {
  clearTimeout(debounceTimer);
  const now = Date.now();
  const wait = now < wheelCooldownUntil ? Math.max(delay, wheelCooldownUntil - now + 60) : delay;
  debounceTimer = setTimeout(() => {
    if (Date.now() < wheelCooldownUntil) {
      scheduleSync(180);
      return;
    }
    syncAll();
  }, wait);
}

const observer = new MutationObserver((mutations) => {
  const hasRelevantMutation = mutations.some((m) => {
    if (isCustomUI(m.target)) return false;
    if (m.addedNodes.length === 0 && m.removedNodes.length === 0) return false;
    const hasElementChange =
      Array.from(m.addedNodes).some((n) => n.nodeType === 1) ||
      Array.from(m.removedNodes).some((n) => n.nodeType === 1);
    return hasElementChange;
  });

  if (!hasRelevantMutation) return;
  scheduleSync(220);
});

observer.observe(document.documentElement, { childList: true, subtree: true });

window.addEventListener(
  'wheel',
  () => {
    wheelCooldownUntil = Date.now() + 450;
  },
  { capture: true, passive: true }
);

window.addEventListener('resize', () => {
  scheduleSync(140);
});

let scrollTimer = null;
document.addEventListener(
  'scroll',
  (e) => {
    if (isCustomUI(e.target)) return;
    if (!cleanMode) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      syncCleanModeOverlays();
    }, 180);
  },
  { capture: true, passive: true }
);
