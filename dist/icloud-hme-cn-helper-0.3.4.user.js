// ==UserScript==
// @name         iCloud CN Hide My Email Helper
// @namespace    https://opencode.local/icloud-hme-cn-helper
// @version      0.3.4
// @description  Local iCloud+ Hide My Email manager for iCloud.com.cn and iCloud.com. Windows & Android friendly.
// @author       opencode
// @homepageURL   https://github.com/Concrise/icloud-hide-my-email-helper
// @updateURL     https://raw.githubusercontent.com/Concrise/icloud-hide-my-email-helper/main/icloud-hide-my-email-helper.user.js
// @downloadURL   https://raw.githubusercontent.com/Concrise/icloud-hide-my-email-helper/main/icloud-hide-my-email-helper.user.js
// @match        https://www.icloud.com.cn/*
// @match        https://www.icloud.com/*
// @match        https://icloud.com.cn/*
// @match        https://icloud.com/*
// @match        https://*.icloud.com.cn/*
// @match        https://*.icloud.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_setClipboard
// @grant        GM.setClipboard
// @connect      icloud.com
// @connect      icloud.com.cn
// @connect      *.icloud.com
// @connect      *.icloud.com.cn
// ==/UserScript==

(function () {
  'use strict';

  const APP_ID = 'opencode-icloud-hme-helper';
  const SCRIPT_VERSION = '0.3.4';
  const CLIENT_BUILD = '2610Hotfix23';
  const CLIENT_ID = '37bd9669-50c3-4d52-af42-1d240d3ac4f3';
  const CN_SETUP_URL = 'https://setup.icloud.com.cn/setup/ws/1';
  const GLOBAL_SETUP_URL = 'https://setup.icloud.com/setup/ws/1';
  const DEFAULT_NOTE = 'Generated through local iCloud HME Helper.';
  const SERVICE_CACHE_KEY = 'opencode-icloud-hme-helper-service-url';
  const PAGE_SIZE_CACHE_KEY = 'opencode-icloud-hme-helper-page-size';
  const KNOWN_CN_SERVICE_URLS = ['https://p217-maildomainws.icloud.com.cn'];
  const LABEL_ALL = '__all_labels__';
  const PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 200];
  const DEFAULT_PAGE_SIZE = 20;
  const MAX_BATCH_CREATE = 10;
  const BATCH_CREATE_DELAY_MS = 35000;
  const QUERY_DEBOUNCE_MS = 160;
  const USE_SHADOW_DOM = !/Android|Mobile|iPhone|iPad/i.test(navigator.userAgent);

  document.querySelectorAll(`[id="${APP_ID}"]`).forEach((element) => element.remove());

  // ---------------------------------------------------------------------------
  // Icons (inline SVG, currentColor, self-contained)
  // ---------------------------------------------------------------------------
  const ICONS = {
    mark: '<svg class="hme-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3.5"/><path d="m4.5 8.2 6.7 4.6a1.4 1.4 0 0 0 1.6 0L19.5 8.2"/></svg>',
    close: '<svg class="hme-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6 18 18M18 6 6 18"/></svg>',
    refresh: '<svg class="hme-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 12a8.5 8.5 0 1 1-2.4-5.9"/><path d="M20.5 4v4.6h-4.6"/></svg>',
    download: '<svg class="hme-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/></svg>',
    search: '<svg class="hme-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.6-3.6"/></svg>',
  };

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const state = {
    loading: false,
    minimized: true,
    error: '',
    info: '',
    setupUrl: '',
    serviceUrl: '',
    emails: [],
    query: '',
    labelFilter: LABEL_ALL,
    statusFilter: 'all', // all | active | inactive
    page: 1,
    pageSize: loadPageSize(),
    selected: new Set(),
  };

  let queryTimer = 0;
  let loadedOnce = false;

  const host = document.createElement('div');
  host.id = APP_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = USE_SHADOW_DOM && host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  const style = document.createElement('style');
  style.textContent = USE_SHADOW_DOM
    ? buildStyles()
    : buildStyles().replace(/:host, \*/g, `#${APP_ID}, #${APP_ID} *`).replace(/:host/g, `#${APP_ID}`);

  const root = document.createElement('div');
  root.className = 'hme-root';

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
    }[char]));
  }

  function loadPageSize() {
    try {
      const raw = Number.parseInt(localStorage.getItem(PAGE_SIZE_CACHE_KEY), 10);
      return PAGE_SIZE_OPTIONS.includes(raw) ? raw : DEFAULT_PAGE_SIZE;
    } catch {
      return DEFAULT_PAGE_SIZE;
    }
  }

  function savePageSize(size) {
    try { localStorage.setItem(PAGE_SIZE_CACHE_KEY, String(size)); } catch {}
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------------------------------------------------------------------------
  // URL / endpoint helpers (unchanged behaviour)
  // ---------------------------------------------------------------------------
  function setupUrlForPage() {
    return location.hostname.endsWith('.cn') ? CN_SETUP_URL : GLOBAL_SETUP_URL;
  }
  function domainBase() {
    return location.hostname.includes('icloud.com.cn') ? 'icloud.com.cn' : 'icloud.com';
  }
  function pageOrigin() {
    return `https://www.${domainBase()}`;
  }
  function withClientParams(url) {
    const parsed = new URL(url);
    if (!parsed.searchParams.has('clientBuildNumber')) parsed.searchParams.set('clientBuildNumber', CLIENT_BUILD);
    if (!parsed.searchParams.has('clientId')) parsed.searchParams.set('clientId', CLIENT_ID);
    return parsed.toString();
  }
  function isCnPage() {
    return location.hostname.endsWith('.cn');
  }
  function normalizeServiceUrl(url) {
    return String(url || '').replace(/\/$/, '');
  }
  function cachedServiceUrl() {
    try { return normalizeServiceUrl(localStorage.getItem(SERVICE_CACHE_KEY)); } catch { return ''; }
  }
  function rememberServiceUrl(url) {
    try { localStorage.setItem(SERVICE_CACHE_KEY, normalizeServiceUrl(url)); } catch {}
  }
  function candidateServiceUrls() {
    return Array.from(new Set([
      cachedServiceUrl(),
      ...(isCnPage() ? KNOWN_CN_SERVICE_URLS : []),
    ].map(normalizeServiceUrl).filter(Boolean)));
  }

  // ---------------------------------------------------------------------------
  // Network layer (verified — GM first, fetch fallback)
  // ---------------------------------------------------------------------------
  function parseJsonResponse(method, url, status, ok, text) {
    let payload;
    try { payload = JSON.parse(text); } catch { payload = null; }
    if (!ok) {
      if (status === 421 && /trustTokens/i.test(text)) {
        throw new Error('iCloud validate 返回 421/trustTokens：当前浏览器会话未被 Apple 视为已信任，或 Firefox 分区 cookie 没有传给 iCloud setup 请求。请尝试刷新页面；如果仍失败，请在脚本管理器里允许本脚本访问 icloud.com.cn，并为 icloud.com.cn 关闭增强跟踪保护后重新登录。');
      }
      throw new Error(`${method} ${new URL(url).pathname} failed: ${status} ${text.slice(0, 160)}`);
    }
    return payload;
  }

  async function requestJsonViaFetch(method, url, data) {
    const requestUrl = withClientParams(url);
    const response = await fetch(requestUrl, {
      method,
      credentials: 'include',
      headers: data === undefined ? { Accept: '*/*' } : { Accept: '*/*', 'Content-Type': 'text/plain' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const text = await response.text();
    return parseJsonResponse(method, requestUrl, response.status, response.ok, text);
  }

  function gmXmlHttpRequest(details) {
    const api = typeof GM_xmlhttpRequest === 'function'
      ? GM_xmlhttpRequest
      : (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function' ? GM.xmlHttpRequest : null);
    if (!api) {
      throw new Error('当前脚本管理器没有提供 GM_xmlhttpRequest，无法启用 Firefox cookie 分区兜底请求。');
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => { if (settled) return; settled = true; fn(value); };
      const request = api({
        ...details,
        onload: (response) => finish(resolve, response),
        onerror: (error) => finish(reject, error),
        ontimeout: () => finish(reject, new Error('GM_xmlhttpRequest timeout')),
      });
      if (request && typeof request.then === 'function') {
        request.then((response) => finish(resolve, response), (error) => finish(reject, error));
      }
    });
  }

  async function requestJsonViaGm(method, url, data) {
    const requestUrl = withClientParams(url);
    const response = await gmXmlHttpRequest({
      method,
      url: requestUrl,
      data: data === undefined ? undefined : JSON.stringify(data),
      headers: { Accept: '*/*', 'Content-Type': 'text/plain', Origin: pageOrigin() },
      timeout: 30000,
      responseType: 'text',
      withCredentials: true,
    });
    const status = Number(response.status || 0);
    return parseJsonResponse(method, requestUrl, status, status >= 200 && status < 300, response.responseText || '');
  }

  async function requestJson(method, url, data) {
    const hasGm = typeof GM_xmlhttpRequest === 'function'
      || (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function');
    if (hasGm) return requestJsonViaGm(method, url, data);
    try {
      return await requestJsonViaFetch(method, url, data);
    } catch (fetchError) {
      const message = fetchError?.message || String(fetchError);
      if (!/421\/trustTokens|Failed to fetch|NetworkError|CORS|Load failed/i.test(message)) throw fetchError;
      try {
        return await requestJsonViaGm(method, url, data);
      } catch (gmError) {
        throw new Error(`${message}\nGM_xmlhttpRequest 兜底也失败：${gmError?.message || gmError}`);
      }
    }
  }

  function assertSuccess(payload, action) {
    if (!payload?.success) {
      throw new Error(`${action} failed: ${payload?.error?.errorMessage || 'unknown response'}`);
    }
    return payload;
  }

  async function ensureService() {
    if (state.serviceUrl) return state.serviceUrl;
    const candidateErrors = [];
    for (const candidate of candidateServiceUrls()) {
      try {
        const payload = await requestJson('GET', `${candidate}/v2/hme/list`);
        if (payload?.success && Array.isArray(payload.result?.hmeEmails)) {
          state.serviceUrl = candidate;
          rememberServiceUrl(candidate);
          return state.serviceUrl;
        }
        candidateErrors.push(`${new URL(candidate).host}: unexpected response`);
      } catch (error) {
        candidateErrors.push(`${new URL(candidate).host}: ${error?.message || error}`);
      }
    }
    state.setupUrl = setupUrlForPage();
    let payload;
    try {
      payload = await requestJson('POST', `${state.setupUrl}/validate`);
    } catch (error) {
      const suffix = candidateErrors.length ? `\n已尝试直连 HME 服务端点：${candidateErrors.join('；')}` : '';
      throw new Error(`${error?.message || error}${suffix}`);
    }
    const serviceUrl = payload?.webservices?.maildomainws?.url
      || payload?.webservices?.premiummailsettings?.url
      || Object.entries(payload?.webservices || {}).find(([key, value]) => (/mail|hme|hide/i.test(key) && value?.url))?.[1]?.url;
    if (!serviceUrl) {
      throw new Error('未发现 premiummailsettings 服务。请确认已登录、账号有 iCloud+，并打开 iCloud+ 页面。');
    }
    state.serviceUrl = normalizeServiceUrl(serviceUrl);
    rememberServiceUrl(state.serviceUrl);
    return state.serviceUrl;
  }

  async function listHme() {
    const service = await ensureService();
    const payload = assertSuccess(await requestJson('GET', `${service}/v2/hme/list`), 'list');
    state.emails = Array.isArray(payload.result?.hmeEmails) ? payload.result.hmeEmails : [];
    for (const id of Array.from(state.selected)) {
      if (!state.emails.some((item) => item.anonymousId === id)) state.selected.delete(id);
    }
  }

  async function generateAndReserve(label, note) {
    const service = await ensureService();
    const generated = assertSuccess(await requestJson('POST', `${service}/v1/hme/generate`), 'generate').result?.hme;
    if (!generated) throw new Error('generate did not return an address');
    return assertSuccess(await requestJson('POST', `${service}/v1/hme/reserve`, {
      hme: generated, label, note: note || DEFAULT_NOTE,
    }), 'reserve').result?.hme;
  }

  async function updateMetadata(anonymousId, label, note) {
    const service = await ensureService();
    assertSuccess(await requestJson('POST', `${service}/v1/hme/updateMetaData`, { anonymousId, label, note }), 'updateMetaData');
  }
  async function deactivate(anonymousId) {
    const service = await ensureService();
    assertSuccess(await requestJson('POST', `${service}/v1/hme/deactivate`, { anonymousId }), 'deactivate');
  }
  async function reactivate(anonymousId) {
    const service = await ensureService();
    assertSuccess(await requestJson('POST', `${service}/v1/hme/reactivate`, { anonymousId }), 'reactivate');
  }
  async function deleteInactive(anonymousId) {
    const service = await ensureService();
    assertSuccess(await requestJson('POST', `${service}/v1/hme/delete`, { anonymousId }), 'delete');
  }

  // ---------------------------------------------------------------------------
  // Status helpers
  // ---------------------------------------------------------------------------
  function setBusy(message) { state.loading = true; state.error = ''; state.info = message || '处理中...'; render(); }
  function setDone(message) { state.loading = false; state.error = ''; state.info = message || ''; render(); }
  function setError(error) { state.loading = false; state.info = ''; state.error = error?.message || String(error); render(); }

  async function run(message, fn) {
    try {
      setBusy(message);
      return await fn();
    } catch (error) {
      setError(error);
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------
  function labelKey(item) { return String(item?.label || '').trim(); }
  function labelTitle(key) { return key || '(无标签)'; }

  function filteredEmails() {
    const query = state.query.trim().toLowerCase();
    const items = state.emails.slice().sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return String(a.label || a.hme).localeCompare(String(b.label || b.hme), 'zh-Hans');
    });
    return items.filter((item) => {
      if (state.statusFilter === 'active' && !item.isActive) return false;
      if (state.statusFilter === 'inactive' && item.isActive) return false;
      if (state.labelFilter !== LABEL_ALL && labelKey(item) !== state.labelFilter) return false;
      if (!query) return true;
      return [item.hme, item.label, item.note, item.origin]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
  }

  function labelStats() {
    const stats = new Map();
    for (const item of state.emails) {
      const key = labelKey(item);
      const current = stats.get(key) || { key, total: 0, active: 0 };
      current.total += 1;
      if (item.isActive) current.active += 1;
      stats.set(key, current);
    }
    return Array.from(stats.values()).sort((a, b) => labelTitle(a.key).localeCompare(labelTitle(b.key), 'zh-Hans'));
  }

  function normalizedPageSize() {
    const raw = Number.parseInt(state.pageSize, 10);
    if (!Number.isFinite(raw) || raw < 1) return DEFAULT_PAGE_SIZE;
    return Math.min(raw, PAGE_SIZE_OPTIONS[PAGE_SIZE_OPTIONS.length - 1]);
  }

  function pageView(items) {
    const pageSize = normalizedPageSize();
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
    const page = Math.min(Math.max(Number.parseInt(state.page, 10) || 1, 1), totalPages);
    state.page = page;
    return { page, pageSize, totalPages, items: items.slice((page - 1) * pageSize, page * pageSize) };
  }

  function getById(anonymousId) { return state.emails.find((item) => item.anonymousId === anonymousId); }

  // ---------------------------------------------------------------------------
  // Clipboard / CSV / random
  // ---------------------------------------------------------------------------
  async function writeClipboard(text) {
    try {
      if (typeof GM_setClipboard === 'function') { GM_setClipboard(text, 'text'); return true; }
      if (typeof GM !== 'undefined' && typeof GM.setClipboard === 'function') { await GM.setClipboard(text, 'text'); return true; }
    } catch {}
    if (!navigator.clipboard?.writeText) return false;
    return Promise.race([
      navigator.clipboard.writeText(text).then(() => true).catch(() => false),
      sleep(1000).then(() => false),
    ]);
  }

  async function copyText(text) {
    const copied = await writeClipboard(text);
    state.info = copied ? '已复制到剪贴板' : '复制失败，请手动选择地址复制';
    state.error = '';
    render();
  }

  function toCsvValue(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }

  function exportCsv() {
    const header = ['hme', 'label', 'note', 'isActive', 'origin', 'forwardToEmail', 'anonymousId', 'createTimestamp'];
    const rows = state.emails.map((item) => header.map((key) => toCsvValue(item[key])).join(','));
    downloadText(`icloud-hme-${new Date().toISOString().slice(0, 10)}.csv`, `\uFEFF${[header.join(','), ...rows].join('\n')}`, 'text/csv;charset=utf-8');
  }

  function downloadText(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function compactTimestamp() { return new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14); }

  function randomToken(length) {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(length);
    if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
  }

  function quickLabel() { return `quick-${compactTimestamp()}-${randomToken(4)}`; }

  async function refresh() {
    await run('正在读取隐藏邮件地址...', async () => {
      await listHme();
      setDone(`已刷新 · 共 ${state.emails.length} 个地址`);
    }).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function render() {
    // Preserve focus + caret + list scroll across the full rebuild.
    const activeElement = shadow.activeElement || document.activeElement;
    const activeField = activeElement?.dataset?.field || '';
    const selStart = typeof activeElement?.selectionStart === 'number' ? activeElement.selectionStart : null;
    const selEnd = typeof activeElement?.selectionEnd === 'number' ? activeElement.selectionEnd : null;
    const prevBody = root.querySelector('.hme-body');
    const prevScroll = prevBody ? prevBody.scrollTop : 0;

    const total = state.emails.length;
    const activeCount = state.emails.filter((item) => item.isActive).length;
    const inactiveCount = total - activeCount;
    const filtered = filteredEmails();
    const view = pageView(filtered);
    const visible = view.items;
    const selectedItems = Array.from(state.selected).map(getById).filter(Boolean);
    const selectedOnPage = visible.filter((item) => state.selected.has(item.anonymousId)).length;
    const connected = Boolean(state.serviceUrl);
    const serviceHost = connected ? new URL(state.serviceUrl).host : '未连接';
    const statusText = state.error || state.info || (connected ? `服务：${serviceHost}` : '准备就绪');
    const statusClass = state.error ? 'error' : (state.loading ? 'busy' : '');

    const labelOptions = labelStats().map((label) => `<option value="${escapeHtml(label.key)}" ${state.labelFilter === label.key ? 'selected' : ''}>${escapeHtml(labelTitle(label.key))} · ${label.total}（启用 ${label.active}）</option>`).join('');
    const pageSizeOptions = PAGE_SIZE_OPTIONS.map((size) => `<option value="${size}" ${normalizedPageSize() === size ? 'selected' : ''}>每页 ${size}</option>`).join('');

    const listHtml = visible.length ? visible.map((item) => {
      const checked = state.selected.has(item.anonymousId) ? 'checked' : '';
      const pillClass = item.isActive ? 'active' : 'inactive';
      const pillText = item.isActive ? '启用' : '停用';
      const actions = item.isActive
        ? '<button class="hme-btn warn" data-action="deactivate">停用</button><button class="hme-btn danger" data-action="deactivate-delete">停用并删除</button>'
        : '<button class="hme-btn ghost" data-action="reactivate">恢复</button><button class="hme-btn danger" data-action="delete">删除</button>';
      return `<div class="hme-item ${item.isActive ? '' : 'is-off'}" data-id="${escapeHtml(item.anonymousId)}">
        <label class="hme-check"><input type="checkbox" data-action="toggle-select" ${checked} aria-label="选择 ${escapeHtml(item.hme)}"></label>
        <div class="hme-item-main">
          <div class="hme-item-head">
            <span class="hme-email">${escapeHtml(item.hme)}</span>
            <span class="hme-pill ${pillClass}">${pillText}</span>
          </div>
          <div class="hme-meta">${escapeHtml(item.label || '(无标签)')}</div>
          ${item.note ? `<div class="hme-note">${escapeHtml(item.note)}</div>` : ''}
          <div class="hme-actions">
            <button class="hme-btn ghost" data-action="copy">复制</button>
            <button class="hme-btn ghost" data-action="edit">编辑</button>
            ${actions}
          </div>
        </div>
      </div>`;
    }).join('') : `<div class="hme-empty">${total ? '没有匹配的隐藏邮件地址' : '点击右上角刷新读取你的隐藏邮件地址'}</div>`;

    const bulkBar = selectedItems.length ? `
      <div class="hme-bulk">
        <span class="hme-bulk-count">已选 ${selectedItems.length}</span>
        <button class="hme-btn warn" data-action="bulk-deactivate" ${selectedItems.some((i) => i.isActive) ? '' : 'disabled'}>批量停用</button>
        <button class="hme-btn danger" data-action="bulk-delete-inactive" ${selectedItems.some((i) => !i.isActive) ? '' : 'disabled'}>删除停用</button>
        <button class="hme-btn danger" data-action="bulk-deactivate-delete">停用并删除</button>
        <button class="hme-btn ghost" data-action="clear-selection">清除</button>
      </div>` : '';

    root.innerHTML = `
      <button class="hme-launcher ${state.minimized ? '' : 'is-open'}" data-action="toggle-panel" aria-label="隐藏邮箱助手">${ICONS.mark}<span>隐藏邮箱</span></button>
      <section class="hme-panel ${state.minimized ? 'hme-hidden' : ''}" role="dialog" aria-label="iCloud 隐藏邮件地址助手">
        <header class="hme-head">
          <div class="hme-brand">
            <span class="hme-brand-mark">${ICONS.mark}</span>
            <div class="hme-brand-text">
              <div class="hme-title">隐藏邮件地址助手</div>
              <div class="hme-subtitle"><span class="hme-dot ${connected ? 'on' : 'off'}" title="${escapeHtml(serviceHost)}"></span>v${SCRIPT_VERSION} · 本地运行</div>
            </div>
          </div>
          <div class="hme-head-actions">
            <button class="hme-icon-btn" data-action="refresh" title="刷新" aria-label="刷新" ${state.loading ? 'disabled' : ''}>${ICONS.refresh}</button>
            <button class="hme-icon-btn" data-action="export-csv" title="导出 CSV" aria-label="导出 CSV" ${total ? '' : 'disabled'}>${ICONS.download}</button>
            <button class="hme-icon-btn" data-action="toggle-panel" title="收起" aria-label="收起">${ICONS.close}</button>
          </div>
        </header>

        <div class="hme-statusbar ${statusClass}" aria-live="polite">${escapeHtml(statusText)}</div>

        <main class="hme-body">
          <div class="hme-search">
            <span class="hme-search-ico">${ICONS.search}</span>
            <input data-field="query" type="search" autocomplete="off" spellcheck="false" placeholder="搜索地址、标签、备注" value="${escapeHtml(state.query)}">
          </div>

          <div class="hme-stats">
            <button class="hme-stat ${state.statusFilter === 'all' ? 'sel' : ''}" data-action="filter-status" data-status="all"><strong>${total}</strong><span>全部</span></button>
            <button class="hme-stat ok ${state.statusFilter === 'active' ? 'sel' : ''}" data-action="filter-status" data-status="active"><strong>${activeCount}</strong><span>启用</span></button>
            <button class="hme-stat off ${state.statusFilter === 'inactive' ? 'sel' : ''}" data-action="filter-status" data-status="inactive"><strong>${inactiveCount}</strong><span>停用</span></button>
          </div>

          <div class="hme-filters">
            <select class="hme-grow" data-field="label-filter" title="按标签筛选">
              <option value="${LABEL_ALL}" ${state.labelFilter === LABEL_ALL ? 'selected' : ''}>全部标签 · ${total}</option>
              ${labelOptions}
            </select>
            <select data-field="page-size" title="每页最大展示数">${pageSizeOptions}</select>
          </div>

          <section class="hme-card">
            <div class="hme-card-title">创建新地址</div>
            <div class="hme-create">
              <input data-field="quick-count" type="number" inputmode="numeric" min="1" max="${MAX_BATCH_CREATE}" step="1" value="1" title="快速创建数量，最多 ${MAX_BATCH_CREATE} 个" class="hme-count">
              <button class="hme-btn" data-action="quick-create" ${state.loading ? 'disabled' : ''}>快速随机创建</button>
            </div>
            <div class="hme-create">
              <input data-field="label-count" type="number" inputmode="numeric" min="1" max="${MAX_BATCH_CREATE}" step="1" value="1" title="按标签创建数量，最多 ${MAX_BATCH_CREATE} 个" class="hme-count">
              <input class="hme-grow" data-field="new-label" autocomplete="off" spellcheck="false" placeholder="标签，例如 github-main">
              <input class="hme-grow" data-field="new-note" autocomplete="off" spellcheck="false" placeholder="备注，可留空">
              <button class="hme-btn ghost" data-action="create" ${state.loading ? 'disabled' : ''}>按标签创建</button>
            </div>
            <div class="hme-hint">批量按社区反馈保守处理：最多 ${MAX_BATCH_CREATE} 个，每个之间自动等待 ${Math.round(BATCH_CREATE_DELAY_MS / 1000)} 秒。</div>
          </section>

          <div class="hme-listbar">
            <div class="hme-listbar-left">
              <button class="hme-btn ghost sm" data-action="select-page" ${visible.length && selectedOnPage < visible.length ? '' : 'disabled'}>本页全选</button>
              <button class="hme-btn ghost sm" data-action="unselect-page" ${selectedOnPage ? '' : 'disabled'}>取消本页</button>
            </div>
            <span class="hme-count-info">显示 ${visible.length} / 共 ${filtered.length}</span>
          </div>

          <div class="hme-list">${listHtml}</div>
          <footer class="hme-foot">
            ${bulkBar}
            <div class="hme-pager">
            <button class="hme-btn ghost sm" data-action="prev-page" ${view.page <= 1 ? 'disabled' : ''}>上一页</button>
            <span class="hme-page-info">第 ${view.page} / ${view.totalPages} 页</span>
            <button class="hme-btn ghost sm" data-action="next-page" ${view.page >= view.totalPages ? 'disabled' : ''}>下一页</button>
            </div>
          </footer>
        </main>
      </section>`;

    // Restore focus, caret and scroll.
    if (activeField) {
      const next = root.querySelector(`[data-field="${activeField}"]`);
      if (next) {
        try { next.focus({ preventScroll: true }); } catch { next.focus(); }
        if (selStart !== null && selEnd !== null && typeof next.setSelectionRange === 'function') {
          try { next.setSelectionRange(selStart, selEnd); } catch {}
        }
      }
    }
    const newBody = root.querySelector('.hme-body');
    if (newBody) newBody.scrollTop = prevScroll;
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  function parentItem(target) { return target.closest('.hme-item'); }
  function fieldValue(name) { return root.querySelector(`[data-field="${name}"]`)?.value?.trim() || ''; }
  function quickCreateCount() {
    const raw = Number.parseInt(fieldValue('quick-count') || '1', 10);
    if (!Number.isFinite(raw) || raw < 1) return 1;
    return Math.min(raw, MAX_BATCH_CREATE);
  }
  function labelCreateCount() {
    const raw = Number.parseInt(fieldValue('label-count') || '1', 10);
    if (!Number.isFinite(raw) || raw < 1) return 1;
    return Math.min(raw, MAX_BATCH_CREATE);
  }

  async function handleAction(action, target) {
    if (action === 'toggle-panel') {
      state.minimized = !state.minimized;
      render();
      if (!state.minimized && !loadedOnce && !state.loading) {
        loadedOnce = true;
        refresh();
      }
      return;
    }
    if (action === 'refresh') { loadedOnce = true; await refresh(); return; }
    if (action === 'export-csv') { if (state.emails.length) exportCsv(); return; }
    if (action === 'clear-selection') { state.selected.clear(); render(); return; }
    if (action === 'filter-status') { state.statusFilter = target.dataset.status || 'all'; state.page = 1; render(); return; }
    if (action === 'prev-page') { state.page = Math.max(1, state.page - 1); render(); return; }
    if (action === 'next-page') { state.page += 1; render(); return; }
    if (action === 'select-page') { for (const item of pageView(filteredEmails()).items) state.selected.add(item.anonymousId); render(); return; }
    if (action === 'unselect-page') { for (const item of pageView(filteredEmails()).items) state.selected.delete(item.anonymousId); render(); return; }

    if (action === 'quick-create') {
      const count = quickCreateCount();
      await run(`正在快速随机创建 ${count} 个隐藏邮件地址...`, async () => {
        const createdItems = [];
        for (let index = 0; index < count; index += 1) {
          const label = quickLabel();
          const created = await generateAndReserve(label, `Quick random batch create ${index + 1}/${count} through local iCloud HME Helper.`);
          createdItems.push({ label, hme: created });
          if (index + 1 < count) {
            state.info = `已创建 ${index + 1}/${count} 个；为降低触发频率限制风险，等待 ${Math.round(BATCH_CREATE_DELAY_MS / 1000)} 秒后继续...`;
            render();
            await sleep(BATCH_CREATE_DELAY_MS);
          }
        }
        await listHme();
        const text = createdItems.map((item) => item.hme).join('\n');
        const copied = await writeClipboard(text);
        if (createdItems.length === 1) {
          const item = createdItems[0];
          setDone(copied ? `已快速创建并复制：${item.hme}（标签：${item.label}）` : `已快速创建，复制失败，请手动复制：${item.hme}（标签：${item.label}）`);
        } else {
          setDone(copied ? `已快速创建 ${createdItems.length} 个地址并复制为多行文本` : `已快速创建 ${createdItems.length} 个地址，复制失败，可导出 CSV 或从列表复制`);
        }
      }).catch(() => {});
      return;
    }

    if (action === 'create') {
      const label = fieldValue('new-label') || `manual-${compactTimestamp()}`;
      const note = fieldValue('new-note');
      const count = labelCreateCount();
      await run(`正在按标签创建 ${count} 个隐藏邮件地址...`, async () => {
        const createdItems = [];
        for (let index = 0; index < count; index += 1) {
          const created = await generateAndReserve(label, note || `Manual batch create ${index + 1}/${count} through local iCloud HME Helper.`);
          createdItems.push(created);
          if (index + 1 < count) {
            state.info = `已按标签创建 ${index + 1}/${count} 个；为降低触发频率限制风险，等待 ${Math.round(BATCH_CREATE_DELAY_MS / 1000)} 秒后继续...`;
            render();
            await sleep(BATCH_CREATE_DELAY_MS);
          }
        }
        await listHme();
        const text = createdItems.join('\n');
        const copied = await writeClipboard(text);
        if (createdItems.length === 1) {
          const created = createdItems[0];
          setDone(copied ? `已创建并复制：${created}` : `已创建，复制失败，请手动复制：${created}`);
        } else {
          setDone(copied ? `已按标签“${label}”创建 ${createdItems.length} 个地址并复制为多行文本` : `已按标签“${label}”创建 ${createdItems.length} 个地址，复制失败，可导出 CSV 或从列表复制`);
        }
      }).catch(() => {});
      return;
    }

    const itemEl = parentItem(target);
    const anonymousId = itemEl?.dataset?.id;
    const item = anonymousId ? getById(anonymousId) : null;

    if (action === 'toggle-select' && anonymousId) {
      if (target.checked) state.selected.add(anonymousId); else state.selected.delete(anonymousId);
      render();
      return;
    }
    if (!item && !action.startsWith('bulk-')) return;

    if (action === 'copy') { await copyText(item.hme); return; }

    if (action === 'edit') {
      const label = prompt('新的标签', item.label || '');
      if (label === null) return;
      const note = prompt('新的备注', item.note || '');
      if (note === null) return;
      await run('正在更新标签和备注...', async () => {
        await updateMetadata(item.anonymousId, label.trim() || item.hme, note.trim());
        await listHme();
        setDone('已更新');
      }).catch(() => {});
      return;
    }
    if (action === 'deactivate') {
      if (!confirm(`停用这个地址？\n${item.hme}`)) return;
      await run('正在停用...', async () => { await deactivate(item.anonymousId); await listHme(); setDone('已停用'); }).catch(() => {});
      return;
    }
    if (action === 'reactivate') {
      if (!confirm(`恢复这个地址？\n${item.hme}`)) return;
      await run('正在恢复...', async () => { await reactivate(item.anonymousId); await listHme(); setDone('已恢复'); }).catch(() => {});
      return;
    }
    if (action === 'delete') {
      if (!confirm(`永久删除这个停用地址？此操作不可恢复。\n${item.hme}`)) return;
      await run('正在删除...', async () => {
        try { await deleteInactive(item.anonymousId); state.selected.delete(item.anonymousId); setDone('已删除'); }
        finally { await listHme(); }
      }).catch(() => {});
      return;
    }
    if (action === 'deactivate-delete') {
      if (!confirm(`先停用再永久删除？此操作不可恢复。\n${item.hme}`)) return;
      await run('正在停用并删除...', async () => {
        try {
          if (item.isActive) await deactivate(item.anonymousId);
          await deleteInactive(item.anonymousId);
          state.selected.delete(item.anonymousId);
          setDone('已停用并删除');
        } finally { await listHme(); }
      }).catch(() => {});
      return;
    }

    const selectedItems = Array.from(state.selected).map(getById).filter(Boolean);

    if (action === 'bulk-deactivate') {
      const targets = selectedItems.filter((s) => s.isActive);
      if (!targets.length) return;
      if (!confirm(`批量停用 ${targets.length} 个启用地址？`)) return;
      await run('正在批量停用...', async () => {
        let ok = 0, fail = 0;
        for (const s of targets) { try { await deactivate(s.anonymousId); ok += 1; } catch { fail += 1; } }
        await listHme();
        setDone(fail ? `已停用 ${ok} 个，失败 ${fail} 个（可刷新后重试）` : `已停用 ${ok} 个地址`);
      }).catch(() => {});
      return;
    }
    if (action === 'bulk-delete-inactive') {
      const targets = selectedItems.filter((s) => !s.isActive);
      if (!targets.length) return;
      if (!confirm(`永久删除 ${targets.length} 个停用地址？此操作不可恢复。`)) return;
      await run('正在批量删除停用地址...', async () => {
        let ok = 0, fail = 0;
        for (const s of targets) {
          try { await deleteInactive(s.anonymousId); state.selected.delete(s.anonymousId); ok += 1; } catch { fail += 1; }
        }
        await listHme();
        setDone(fail ? `已删除 ${ok} 个，失败 ${fail} 个（可刷新后重试）` : `已删除 ${ok} 个地址`);
      }).catch(() => {});
      return;
    }
    if (action === 'bulk-deactivate-delete') {
      if (!selectedItems.length) return;
      if (!confirm(`先停用再永久删除选中的 ${selectedItems.length} 个地址？此操作不可恢复。`)) return;
      await run('正在批量停用并删除...', async () => {
        let ok = 0, fail = 0;
        for (const s of selectedItems) {
          try {
            if (s.isActive) await deactivate(s.anonymousId);
            await deleteInactive(s.anonymousId);
            state.selected.delete(s.anonymousId);
            ok += 1;
          } catch { fail += 1; }
        }
        await listHme();
        setDone(fail ? `已处理 ${ok} 个，失败 ${fail} 个（可刷新后重试）` : `已停用并删除 ${ok} 个地址`);
      }).catch(() => {});
    }
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    if (target.dataset.action === 'toggle-select') return; // handled on change
    event.preventDefault();
    clearTimeout(queryTimer);
    handleAction(target.dataset.action, target).catch(() => {});
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (target?.dataset?.action === 'toggle-select') { handleAction('toggle-select', target).catch(() => {}); return; }
    if (target?.dataset?.field === 'label-filter') { state.labelFilter = target.value || ''; state.page = 1; render(); return; }
    if (target?.dataset?.field === 'page-size') {
      const next = Number.parseInt(target.value, 10);
      state.pageSize = PAGE_SIZE_OPTIONS.includes(next) ? next : DEFAULT_PAGE_SIZE;
      savePageSize(state.pageSize);
      state.page = 1;
      render();
    }
  });

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (target?.dataset?.field === 'query') {
      state.query = target.value;
      clearTimeout(queryTimer);
      queryTimer = setTimeout(() => { state.page = 1; render(); }, QUERY_DEBOUNCE_MS);
    }
  });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && event.target?.dataset?.field === 'query') {
      state.query = '';
      state.page = 1;
      clearTimeout(queryTimer);
      render();
    }
  });

  // ---------------------------------------------------------------------------
  // Mount
  // ---------------------------------------------------------------------------
  function showFatalError(error) {
    const message = error?.stack || error?.message || String(error);
    const fallback = document.createElement('button');
    fallback.id = `${APP_ID}-fallback`;
    fallback.textContent = 'HME 助手加载失败';
    fallback.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;border:0;border-radius:999px;padding:12px 14px;background:#b91c1c;color:#fff;font:700 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 12px 28px rgba(0,0,0,.28);';
    fallback.addEventListener('click', () => alert(`iCloud HME Helper 初始化失败:\n${message}`));
    (document.body || document.documentElement).append(fallback);
  }

  function ensureMounted() {
    const parent = document.body || document.documentElement;
    if (parent && !host.isConnected) parent.append(host);
  }

  try {
    shadow.append(style, root);
    ensureMounted();
    render();
    setInterval(ensureMounted, 1500);
  } catch (error) {
    console.error('[iCloud HME Helper] mount failed', error);
    showFatalError(error);
  }

  // ---------------------------------------------------------------------------
  // Styles
  // ---------------------------------------------------------------------------
  function buildStyles() {
    return `
    :host { all: initial; }
    :host, * { box-sizing: border-box; }
    :host {
      --accent: #2f6fed; --accent-press: #2257c9; --accent-soft: rgba(47,111,237,.12);
      --bg: rgba(252,253,255,.78); --surface: #ffffff; --surface-2: #f4f6fb; --surface-3: #eef1f8;
      --text: #0c1322; --muted: #5a6473; --faint: #8a93a3;
      --border: rgba(15,23,42,.10); --border-strong: rgba(15,23,42,.16);
      --ok-bg: #e3f6ea; --ok-fg: #16794a; --off-bg: #eceff5; --off-fg: #5a6473;
      --danger: #e0413c; --danger-press: #c5302c; --warn: #e88a1a; --warn-fg: #6b3b06;
      --shadow: 0 26px 70px rgba(15,23,42,.32), 0 4px 16px rgba(15,23,42,.12);
      --radius: 22px; --radius-sm: 13px;
      color-scheme: light dark;
      color: var(--text); line-height: 1.45;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent;
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --accent: #5a93ff; --accent-press: #427ef0; --accent-soft: rgba(90,147,255,.16);
        --bg: rgba(18,22,31,.82); --surface: #1a2030; --surface-2: #141925; --surface-3: #1f2738;
        --text: #eef2f8; --muted: #9aa4b4; --faint: #6c7689;
        --border: rgba(148,163,184,.18); --border-strong: rgba(148,163,184,.28);
        --ok-bg: rgba(34,197,94,.16); --ok-fg: #6ee7a0; --off-bg: rgba(148,163,184,.16); --off-fg: #aab4c4;
        --danger: #ff6b66; --danger-press: #ff8884; --warn: #f5a93a; --warn-fg: #ffd9a3;
        --shadow: 0 26px 70px rgba(0,0,0,.55), 0 4px 16px rgba(0,0,0,.4);
      }
    }

    .hme-ico { width: 18px; height: 18px; flex: none; display: block; }
    .hme-hidden { display: none !important; }

    /* Launcher */
    .hme-launcher {
      position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
      display: inline-flex; align-items: center; gap: 8px;
      border: 0; border-radius: 999px; padding: 12px 18px 12px 15px;
      background: var(--accent); color: #fff; cursor: pointer;
      font: 600 14px/1 inherit; letter-spacing: .01em;
      box-shadow: 0 14px 30px rgba(47,111,237,.42), 0 2px 6px rgba(0,0,0,.18);
      touch-action: manipulation; user-select: none; pointer-events: auto;
      transition: transform .18s cubic-bezier(.2,.8,.2,1), box-shadow .18s ease, background .15s;
    }
    .hme-launcher:hover { transform: translateY(-2px); }
    .hme-launcher:active { transform: scale(.96); }
    .hme-launcher.is-open { background: var(--surface-3); color: var(--text); box-shadow: 0 8px 22px rgba(0,0,0,.18); }
    .hme-launcher .hme-ico { width: 19px; height: 19px; }

    /* Panel */
    .hme-panel {
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
      width: min(1120px, calc(100vw - 32px));
      height: calc(100vh - 32px);
      height: calc(100dvh - 32px);
      min-height: 420px; max-height: none;
      display: grid; grid-template-rows: auto auto minmax(0, 1fr); overflow: hidden;
      border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--bg); color: var(--text);
      box-shadow: var(--shadow);
      backdrop-filter: blur(28px) saturate(180%); -webkit-backdrop-filter: blur(28px) saturate(180%);
      font: 14px/1.45 inherit; pointer-events: auto;
      animation: hme-pop .22s cubic-bezier(.2,.85,.25,1);
    }
    @keyframes hme-pop { from { opacity: 0; transform: translateY(10px) scale(.98); } to { opacity: 1; transform: none; } }

    /* Header */
    .hme-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 13px 14px 12px; }
    .hme-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .hme-brand-mark { display: grid; place-items: center; width: 34px; height: 34px; flex: none; border-radius: 11px; background: var(--accent-soft); color: var(--accent); }
    .hme-brand-mark .hme-ico { width: 19px; height: 19px; }
    .hme-title { font-weight: 650; font-size: 15px; letter-spacing: .01em; }
    .hme-subtitle { margin-top: 2px; display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 11.5px; }
    .hme-dot { width: 7px; height: 7px; border-radius: 999px; flex: none; }
    .hme-dot.on { background: #29c265; box-shadow: 0 0 0 3px rgba(41,194,101,.18); }
    .hme-dot.off { background: var(--warn); box-shadow: 0 0 0 3px rgba(232,138,26,.18); }
    .hme-head-actions { display: flex; align-items: center; gap: 4px; }
    .hme-icon-btn { display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 10px; background: transparent; color: var(--muted); cursor: pointer; touch-action: manipulation; transition: background .14s, color .14s; }
    .hme-icon-btn:hover { background: var(--surface-3); color: var(--text); }
    .hme-icon-btn:active { transform: scale(.92); }
    .hme-icon-btn:disabled { opacity: .4; cursor: not-allowed; }

    /* Status bar */
    .hme-statusbar { flex: none; padding: 0 16px 10px; min-height: 14px; color: var(--muted); font-size: 11.5px; line-height: 1.4; word-break: break-word; }
    .hme-statusbar.busy { color: var(--accent); }
    .hme-statusbar.error { color: var(--danger); }

    /* Body (scroll region) */
    .hme-body { min-height: 0; height: 100%; overflow-y: auto; overflow-x: hidden; padding: 4px 14px 18px; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; scrollbar-gutter: stable; }
    .hme-body::-webkit-scrollbar { width: 9px; }
    .hme-body::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }

    /* Search */
    .hme-search { position: relative; }
    .hme-search-ico { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--faint); pointer-events: none; }
    .hme-search input { width: 100%; padding: 11px 12px 11px 38px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text); font: 13.5px inherit; outline: none; transition: border-color .15s, box-shadow .15s; }
    input, textarea, select { font-family: inherit; }
    input:focus, select:focus { border-color: var(--accent); box-shadow: 0 0 0 3.5px var(--accent-soft); }
    input::placeholder { color: var(--faint); }

    /* Stats (also act as status filter) */
    .hme-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
    .hme-stat { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 9px 11px; border: 1.5px solid transparent; border-radius: 13px; background: var(--surface-3); color: var(--text); cursor: pointer; text-align: left; touch-action: manipulation; transition: border-color .15s, transform .1s, background .15s; }
    .hme-stat:active { transform: scale(.97); }
    .hme-stat strong { font-size: 19px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
    .hme-stat span { font-size: 11px; color: var(--muted); }
    .hme-stat.sel { border-color: var(--accent); background: var(--accent-soft); }
    .hme-stat.ok strong { color: var(--ok-fg); }
    .hme-stat.off strong { color: var(--off-fg); }

    /* Filters */
    .hme-filters { display: flex; gap: 8px; margin-top: 10px; }
    .hme-grow { flex: 1 1 auto; min-width: 0; }
    select { padding: 9px 10px; border: 1px solid var(--border); border-radius: 11px; background: var(--surface); color: var(--text); font: 13px inherit; outline: none; cursor: pointer; max-width: 100%; }
    .hme-filters select:last-child { flex: 0 0 108px; }

    /* Card */
    .hme-card { margin-top: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 16px; background: var(--surface-2); }
    .hme-card-title { font-weight: 600; font-size: 12.5px; color: var(--muted); margin-bottom: 9px; letter-spacing: .02em; }
    .hme-create { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .hme-create + .hme-create { margin-top: 8px; }
    .hme-create input { padding: 9px 11px; border: 1px solid var(--border); border-radius: 11px; background: var(--surface); color: var(--text); font: 13px inherit; outline: none; }
    .hme-count { width: 64px; flex: 0 0 64px; text-align: center; }
    .hme-hint { margin-top: 9px; font-size: 11px; color: var(--faint); line-height: 1.45; }

    /* Buttons */
    .hme-btn { border: 0; border-radius: 11px; padding: 10px 13px; background: var(--accent); color: #fff; cursor: pointer; font: 600 13px inherit; white-space: nowrap; touch-action: manipulation; user-select: none; transition: filter .14s, transform .1s, background .14s; }
    .hme-btn:hover { filter: brightness(1.05); }
    .hme-btn:active { transform: scale(.95); }
    .hme-btn:disabled { opacity: .42; cursor: not-allowed; transform: none; filter: none; }
    .hme-btn.ghost { background: var(--surface-3); color: var(--text); }
    .hme-btn.danger { background: var(--danger); color: #fff; }
    .hme-btn.warn { background: var(--warn); color: #fff; }
    .hme-btn.sm { padding: 7px 11px; font-size: 12px; border-radius: 9px; }

    /* List header bar */
    .hme-listbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 14px; padding: 0 2px 2px; }
    .hme-listbar-left { display: flex; gap: 6px; }
    .hme-count-info { font-size: 11.5px; color: var(--faint); white-space: nowrap; font-variant-numeric: tabular-nums; }

    /* List */
    .hme-list { margin-top: 8px; display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); align-items: start; gap: 10px; }
    .hme-item { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 9px; padding: 10px 11px; border: 1px solid var(--border); border-radius: 15px; background: var(--surface); transition: border-color .14s, background .14s; }
    .hme-item.is-off { background: var(--surface-2); }
    .hme-check { display: flex; align-items: flex-start; padding-top: 1px; }
    .hme-check input { width: 19px; height: 19px; accent-color: var(--accent); cursor: pointer; flex: none; }
    .hme-item-main { min-width: 0; }
    .hme-item-head { display: flex; align-items: center; gap: 8px; }
    .hme-email { flex: 1 1 auto; min-width: 0; font-family: ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace; font-size: 12.5px; font-weight: 600; color: var(--text); word-break: break-all; }
    .hme-pill { flex: none; border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; letter-spacing: .02em; }
    .hme-pill.active { background: var(--ok-bg); color: var(--ok-fg); }
    .hme-pill.inactive { background: var(--off-bg); color: var(--off-fg); }
    .hme-meta { margin-top: 4px; color: var(--muted); font-size: 12.5px; word-break: break-word; }
    .hme-note { margin-top: 2px; color: var(--faint); font-size: 11.5px; word-break: break-word; }
    .hme-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 9px; }
    .hme-actions .hme-btn { padding: 7px 10px; font-size: 12px; border-radius: 9px; }
    .hme-empty { margin-top: 8px; padding: 26px 18px; text-align: center; color: var(--faint); border: 1px dashed var(--border-strong); border-radius: 15px; font-size: 13px; }

    /* Footer */
    .hme-foot { margin: 14px -14px -18px; border-top: 1px solid var(--border); background: var(--bg); }
    .hme-bulk { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; padding: 10px 14px; border-bottom: 1px solid var(--border); }
    .hme-bulk-count { font-size: 12.5px; font-weight: 600; color: var(--text); margin-right: 2px; }
    .hme-bulk .hme-btn { padding: 8px 11px; font-size: 12px; }
    .hme-pager { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 10px 14px; }
    .hme-page-info { font-size: 12px; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }

    /* Mobile / narrow */
    @media (max-width: 560px) {
      .hme-launcher { right: 12px; bottom: 12px; padding: 13px 18px 13px 16px; }
      .hme-panel {
        top: 6px; right: 6px; left: 6px; bottom: 6px; width: auto;
        height: auto; min-height: 0; max-height: none; border-radius: 18px;
      }
      .hme-body { padding: 4px 12px 20px; }
      .hme-foot { margin: 14px -12px -20px; }
      .hme-list { grid-template-columns: 1fr; }
      /* 16px inputs prevent mobile zoom-on-focus */
      .hme-search input, .hme-create input, select { font-size: 16px; }
      .hme-btn { padding: 11px 13px; }
      .hme-actions .hme-btn, .hme-btn.sm { padding: 9px 12px; font-size: 12.5px; }
      .hme-create .hme-btn { flex: 1 1 auto; }
      .hme-check input { width: 22px; height: 22px; }
    }
    @media (max-width: 380px) {
      .hme-stat strong { font-size: 17px; }
      .hme-filters { flex-direction: column; }
      .hme-filters select:last-child { flex: 1 1 auto; }
    }`;
  }
})();
