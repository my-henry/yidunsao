(function() {
  const depthSlider = document.getElementById('depthSlider');
  const timeoutSlider = document.getElementById('timeoutSlider');
  const concurrencySlider = document.getElementById('concurrencySlider');
  const retryCountSlider = document.getElementById('retryCountSlider');
  const retryDelaySlider = document.getElementById('retryDelaySlider');
  const depthValue = document.getElementById('depthValue');
  const timeoutValue = document.getElementById('timeoutValue');
  const concurrencyValue = document.getElementById('concurrencyValue');
  const retryCountValue = document.getElementById('retryCountValue');
  const retryDelayValue = document.getElementById('retryDelayValue');

  function syncSliderDisplay(slider, displaySpan) {
    if (!slider || !displaySpan) return;
    const update = () => { displaySpan.innerText = slider.value; };
    slider.addEventListener('input', update);
    slider.addEventListener('change', update);
    update();
  }
  syncSliderDisplay(depthSlider, depthValue);
  syncSliderDisplay(timeoutSlider, timeoutValue);
  syncSliderDisplay(concurrencySlider, concurrencyValue);
  syncSliderDisplay(retryCountSlider, retryCountValue);
  syncSliderDisplay(retryDelaySlider, retryDelayValue);

  function getSliderValue(slider) {
    return parseInt(slider.value, 10);
  }

  function toast(message) {
    mdui.snackbar({ message });
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        console.warn('Clipboard API 复制失败，尝试备用方案', err);
      }
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch (err) {
      console.error('execCommand 复制失败', err);
    }
    document.body.removeChild(textarea);
    return copied;
  }

  let totalUrls = 0;
  let isScanning = false;
  let isPaused = false;
  let currentFileBlob = null;
  let currentFileOriginal = null;

  let currentWs = null;
  let abortController = null;

  const progressContainer = document.getElementById('progressContainer');
  const scanProgress = document.getElementById('scanProgress');
  const progressPercent = document.getElementById('progressPercent');
  const statScanned = document.getElementById('statScanned');
  const statSuccess = document.getElementById('statSuccess');
  const statFailed = document.getElementById('statFailed');
  const statNodes = document.getElementById('statNodes');
  const statDuplicates = document.getElementById('statDuplicates');
  const logField = createOutput('log', 'logEmpty');
  const resultField = createOutput('result', 'resultEmpty');
  const foundNodes = new Set();
  let dedupeNodes = false;

  const htmlToggle = document.getElementById('html');
  const traverseToggle = document.getElementById('traverse');
  const extensionsField = document.getElementById('extensions');

  function syncScanModeAvailability() {
    const htmlOn = htmlToggle.checked;
    traverseToggle.disabled = !htmlOn;
    if (!htmlOn) traverseToggle.checked = false;
    const traverseOn = htmlOn && traverseToggle.checked;
    const depthRow = depthSlider.closest('.slider-row');
    depthSlider.disabled = !traverseOn;
    depthSlider.toggleAttribute('disabled', !traverseOn);
    if (depthRow) depthRow.classList.toggle('is-disabled', !traverseOn);
    extensionsField.disabled = !traverseOn;
    extensionsField.toggleAttribute('disabled', !traverseOn);
    const extRow = extensionsField.closest('.form-row');
    if (extRow) extRow.classList.toggle('is-disabled', !traverseOn);
  }
  htmlToggle.addEventListener('change', syncScanModeAvailability);
  traverseToggle.addEventListener('change', syncScanModeAvailability);
  syncScanModeAvailability();

  const retryToggle = document.getElementById('retry');
  const retryCountRow = document.getElementById('retryCountRow');
  const retryDelayRow = document.getElementById('retryDelayRow');

  function syncRetryAvailability() {
    const retryOn = retryToggle.checked;
    for (const [slider, row] of [[retryCountSlider, retryCountRow], [retryDelaySlider, retryDelayRow]]) {
      if (!slider) continue;
      slider.disabled = !retryOn;
      slider.toggleAttribute('disabled', !retryOn);
      if (row) row.classList.toggle('is-disabled', !retryOn);
    }
  }
  retryToggle.addEventListener('change', syncRetryAvailability);
  syncRetryAvailability();

  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const stopBtn = document.getElementById('stopBtn');

  let currentSubUrl = '';
  let currentClashUrl = '';

  function hasScanTargets() {
    return Boolean(currentFileBlob) && totalUrls > 0;
  }

  function refreshInputState() {
    if (startBtn) startBtn.disabled = isScanning || !hasScanTargets();
    if (apiSearchBtn) apiSearchBtn.disabled = apiBusy || isScanning || hasUserFile();
    setRemoveVisible(hasPickedFile());
  }

  let removeVisible = false;
  let removeFadeTimer = 0;

  function setRemoveVisible(visible) {
    if (!clearFileBtn || visible === removeVisible) return;
    removeVisible = visible;
    clearTimeout(removeFadeTimer);

    if (visible || reduceMotion()) {
      clearFileBtn.classList.remove('is-fading');
      clearFileBtn.classList.toggle('is-hidden', !visible);
      return;
    }

    clearFileBtn.classList.add('is-fading');
    removeFadeTimer = setTimeout(() => {
      clearFileBtn.classList.add('is-hidden');
      clearFileBtn.classList.remove('is-fading');
    }, motionMs('--mdui-motion-duration-short2', 100));
  }

  function setButtonsEnabled(scanning) {
    pauseBtn.disabled = !scanning;
    stopBtn.disabled = !scanning;
    refreshInputState();
    if (!scanning) {
      if (isPaused) {
        isPaused = false;
        pauseBtn.icon = 'pause';
        pauseBtn.textContent = '暂停';
      }
    }
  }

  function createOutput(rootId, emptyId) {
    const root = document.getElementById(rootId);
    const text = root ? root.querySelector('.output-text') : null;
    const empty = document.getElementById(emptyId);

    let follow = true;
    let rafId = 0;
    let autoScrollTop = -1;
    let queued = [];
    let flushRaf = 0;
    let flushTimer = 0;

    function nearBottom() {
      return root ? root.scrollHeight - root.scrollTop - root.clientHeight < 24 : true;
    }

    function scrollToBottom() {
      if (!root) return;
      const target = root.scrollHeight - root.clientHeight;
      if (target - root.scrollTop <= 0.5) return;

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        root.scrollTop = target;
        autoScrollTop = root.scrollTop;
        return;
      }
      if (rafId) return;
      const step = () => {
        if (!follow) {
          rafId = 0;
          return;
        }
        const goal = root.scrollHeight - root.clientHeight;
        const gap = goal - root.scrollTop;
        if (gap <= 0.5) {
          root.scrollTop = goal;
          autoScrollTop = root.scrollTop;
          rafId = 0;
          return;
        }
        root.scrollTop += Math.max(2, gap * 0.35);
        autoScrollTop = root.scrollTop;
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    }

    if (root) {
      root.addEventListener('scroll', () => {
        if (rafId) return;
        if (autoScrollTop >= 0 && Math.abs(root.scrollTop - autoScrollTop) < 2) return;
        follow = nearBottom();
      }, { passive: true });
      root.addEventListener('wheel', (e) => {
        if (e.deltaY < 0) follow = false;
      }, { passive: true });
      root.addEventListener('touchstart', () => {
        if (!nearBottom()) follow = false;
      }, { passive: true });
      root.addEventListener('keydown', (e) => {
        if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) follow = false;
        if (['ArrowDown', 'PageDown', 'End'].includes(e.key)) follow = true;
      });
    }

    function syncEmptyState() {
      const hasText = !!(text && text.firstChild);
      if (empty) empty.hidden = hasText;
      if (root) root.classList.toggle('is-filled', hasText);
    }

    function flash() {
      if (!root || root.classList.contains('flash-animation')) return;
      root.classList.add('flash-animation');
      setTimeout(() => root.classList.remove('flash-animation'), 400);
    }

    const FLUSH_CHUNK = 300;

    function clearScheduled() {
      if (flushRaf) {
        cancelAnimationFrame(flushRaf);
        flushRaf = 0;
      }
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = 0;
      }
    }

    function flush() {
      clearScheduled();
      if (!text || queued.length === 0) return;
      const lines = queued.length > FLUSH_CHUNK ? queued.splice(0, FLUSH_CHUNK) : queued;
      if (lines === queued) queued = [];
      text.appendChild(document.createTextNode(lines.join('\n') + '\n'));
      syncEmptyState();
      if (root && follow) scrollToBottom();
      flash();
      if (queued.length > 0) scheduleFlush();
    }

    function drain() {
      while (queued.length > 0) flush();
    }

    function scheduleFlush() {
      if (flushRaf || flushTimer) return;
      flushRaf = requestAnimationFrame(() => {
        flushRaf = 0;
        flush();
      });
      flushTimer = setTimeout(() => {
        flushTimer = 0;
        flush();
      }, 120);
    }

    return {
      root,
      flush: drain,
      get value() {
        drain();
        return text ? text.textContent : '';
      },
      get hasContent() {
        return queued.length > 0 || !!(text && text.firstChild);
      },
      set value(next) {
        if (!text) return;
        queued = [];
        clearScheduled();
        cancelAnimationFrame(rafId);
        rafId = 0;
        text.textContent = next == null ? '' : String(next);
        if (root) {
          root.scrollTop = 0;
          autoScrollTop = 0;
        }
        follow = true;
        syncEmptyState();
      },
      append(line) {
        if (!text) return;
        queued.push(String(line));
        scheduleFlush();
      },
    };
  }

  function appendToTextField(field, text) {
    if (!field) return;
    field.append(text);
  }

  function updateActionState() {
    const hasNodes = !!(resultField && resultField.hasContent);
    const hasSub = !!currentSubUrl;
    const states = [
      ['copyBtn', hasNodes],
      ['exportBtn', hasNodes],
      ['copySubUrlBtn', hasSub],
      ['importClashBtn', !!currentClashUrl],
    ];
    states.forEach(([id, enabled]) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !enabled;
    });
  }

  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function motionMs(name, fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (value.endsWith('ms')) return parseFloat(value);
    if (value.endsWith('s')) return parseFloat(value) * 1000;
    return fallback;
  }

  function motionEasing(fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue('--mdui-motion-easing-standard').trim();
    return value || fallback;
  }

  function setStatNumber(el, value) {
    if (!el) return;
    const next = String(value ?? 0);
    if (el.textContent === next) return;
    el.textContent = next;
    if (reduceMotion()) return;
    el.classList.remove('is-bump');
    void el.offsetWidth;
    el.classList.add('is-bump');
  }

  function updateStatsUI(data) {
    setStatNumber(statScanned, data.scanned ?? 0);
    setStatNumber(statSuccess, data.success ?? 0);
    setStatNumber(statFailed, data.failed ?? 0);
    setStatNumber(statDuplicates, data.duplicates ?? 0);
    setStatNumber(statNodes, data.nodes ?? 0);
  }

  let pendingStats = null;
  let statsRaf = 0;
  let statsTimer = 0;

  function scheduleStatsUi(data) {
    pendingStats = data;
    if (statsRaf || statsTimer) return;
    statsRaf = requestAnimationFrame(() => {
      statsRaf = 0;
      flushStatsUi();
    });
    statsTimer = setTimeout(() => {
      statsTimer = 0;
      flushStatsUi();
    }, 120);
  }

  function flushStatsUi() {
    if (statsRaf) {
      cancelAnimationFrame(statsRaf);
      statsRaf = 0;
    }
    if (statsTimer) {
      clearTimeout(statsTimer);
      statsTimer = 0;
    }
    if (!pendingStats) return;
    const data = pendingStats;
    pendingStats = null;
    updateStatsUI(data);
    if (totalUrls > 0) {
      const scanned = data.scanned || 0;
      const percent = Math.min(100, Math.floor((scanned / totalUrls) * 100));
      if (scanProgress) scanProgress.value = percent;
      if (progressPercent) progressPercent.innerText = `${percent}%`;
    }
  }

  const statsBody = document.getElementById('statsBody');
  const statsIdle = document.getElementById('statsIdle');
  const statGrid = document.getElementById('statsGrid');
  const statTotalItem = document.getElementById('statTotalItem');
  const statTypeAnchor = document.getElementById('statDuplicatesItem') || statTotalItem;

  function revealStats() {
    if (!statGrid || !statGrid.hidden) return;
    statGrid.hidden = false;

    if (statsIdle) {
      const hideIdle = () => { statsIdle.hidden = true; };
      if (reduceMotion()) {
        hideIdle();
      } else {
        const fade = statsIdle.animate(
          [{ opacity: 1 }, { opacity: 0 }],
          { duration: motionMs('--mdui-motion-duration-short3', 150), easing: motionEasing('cubic-bezier(0.2, 0, 0, 1)') },
        );
        fade.onfinish = hideIdle;
        setTimeout(hideIdle, 400);
      }
    }

    Array.from(statGrid.children).forEach((row, i) => {
      row.classList.remove('is-in');
      setTimeout(() => row.classList.add('is-in'), 120 + i * 50);
    });
  }

  const NODE_TYPE_DEFS = [
    { key: 'ss', label: 'SS 节点', schemes: ['ss'] },
    { key: 'ssr', label: 'SSR 节点', schemes: ['ssr'] },
    { key: 'vmess', label: 'VMess 节点', schemes: ['vmess'] },
    { key: 'vless', label: 'VLESS 节点', schemes: ['vless'] },
    { key: 'trojan', label: 'Trojan 节点', schemes: ['trojan'] },
    { key: 'hysteria2', label: 'Hysteria2 节点', schemes: ['hysteria2', 'hy2'] },
    { key: 'tuic', label: 'TUIC 节点', schemes: ['tuic'] },
    { key: 'anytls', label: 'AnyTLS 节点', schemes: ['anytls'] },
  ];
  const NODE_TYPE_ORDER = new Map(NODE_TYPE_DEFS.map((def, i) => [def.key, i]));
  const nodeTypeRows = new Map();
  const nodeTypeCounts = new Map();

  function nodeTypeOf(link) {
    const match = /^([a-z0-9]+):\/\//i.exec(String(link || '').trim());
    if (!match) return null;
    const scheme = match[1].toLowerCase();
    return NODE_TYPE_DEFS.find((def) => def.schemes.includes(scheme)) || null;
  }

  function createTypeRow(def) {
    const row = document.createElement('div');
    row.className = 'stat-item is-collapse';
    row.dataset.type = def.key;

    const label = document.createElement('span');
    label.className = 'stat-label';
    label.textContent = def.label;

    const number = document.createElement('span');
    number.className = 'stat-number';
    number.textContent = '0';

    row.append(label, number);
    return row;
  }

  let lastTypeOrder = '';

  function sortTypeRows() {
    if (!statGrid || nodeTypeRows.size < 2) return;
    const rows = [...nodeTypeRows.values()].sort((a, b) => {
      const diff = (nodeTypeCounts.get(b.dataset.type) || 0) - (nodeTypeCounts.get(a.dataset.type) || 0);
      return diff || NODE_TYPE_ORDER.get(a.dataset.type) - NODE_TYPE_ORDER.get(b.dataset.type);
    });

    const orderKey = rows.map((row) => row.dataset.type).join();
    if (orderKey === lastTypeOrder) return;
    lastTypeOrder = orderKey;

    const before = new Map(rows.map((row) => [row, row.getBoundingClientRect().top]));
    rows.forEach((row) => statGrid.insertBefore(row, statTypeAnchor));
    if (reduceMotion()) return;

    const duration = motionMs('--mdui-motion-duration-medium2', 300);
    const easing = motionEasing('cubic-bezier(0.2, 0, 0, 1)');

    rows.forEach((row) => {
      const delta = before.get(row) - row.getBoundingClientRect().top;
      if (!delta) return;
      row.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: 'none' }],
        { duration, easing },
      );
    });
  }

  let typeUiRaf = 0;
  let typeUiTimer = 0;
  const dirtyTypeCounts = new Set();

  function scheduleTypeUi() {
    if (typeUiRaf || typeUiTimer) return;
    typeUiRaf = requestAnimationFrame(() => {
      typeUiRaf = 0;
      flushTypeUi();
    });
    typeUiTimer = setTimeout(() => {
      typeUiTimer = 0;
      flushTypeUi();
    }, 120);
  }

  function flushTypeUi() {
    if (typeUiRaf) {
      cancelAnimationFrame(typeUiRaf);
      typeUiRaf = 0;
    }
    if (typeUiTimer) {
      clearTimeout(typeUiTimer);
      typeUiTimer = 0;
    }
    if (!statGrid) return;
    dirtyTypeCounts.forEach((key) => {
      const row = nodeTypeRows.get(key);
      if (row) setStatNumber(row.querySelector('.stat-number'), nodeTypeCounts.get(key) || 0);
    });
    dirtyTypeCounts.clear();
    sortTypeRows();
    updateActionState();
  }

  function bumpNodeType(link) {
    const def = nodeTypeOf(link);
    if (!def || !statGrid) return;

    if (!nodeTypeRows.has(def.key)) {
      const row = createTypeRow(def);
      nodeTypeRows.set(def.key, row);
      statGrid.insertBefore(row, statTypeAnchor);
      void row.offsetHeight;
      setTimeout(() => row.classList.add('is-in'), 0);
    }

    nodeTypeCounts.set(def.key, (nodeTypeCounts.get(def.key) || 0) + 1);
    dirtyTypeCounts.add(def.key);
    scheduleTypeUi();
  }

  function ingestNodes(list) {
    let added = 0;
    for (const link of list) {
      if (dedupeNodes && foundNodes.has(link)) continue;
      foundNodes.add(link);
      resultField.append(link);
      bumpNodeType(link);
      added++;
    }
    if (added > 0) updateActionState();
  }

  function resetNodeTypes() {
    lastTypeOrder = '';
    dirtyTypeCounts.clear();
    if (typeUiRaf) {
      cancelAnimationFrame(typeUiRaf);
      typeUiRaf = 0;
    }
    if (typeUiTimer) {
      clearTimeout(typeUiTimer);
      typeUiTimer = 0;
    }
    nodeTypeRows.forEach((row) => row.remove());
    nodeTypeRows.clear();
    nodeTypeCounts.clear();
    if (statsBody) statsBody.scrollTop = 0;
  }

  function generateSessionId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
  }

  function connectWebSocket(sessionId) {
    return new Promise((resolve, reject) => {
      if (currentWs && currentWs.readyState === WebSocket.OPEN) {
        currentWs.close();
      }
      const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProto}//${location.host}?sessionId=${sessionId}`);
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('WebSocket 连接超时'));
      }, 5000);
      ws.onopen = () => {
        clearTimeout(timeout);
        currentWs = ws;
        resolve(ws);
      };
      ws.onerror = (err) => {
        clearTimeout(timeout);
        reject(err);
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (currentWs === ws) currentWs = null;
        if (isScanning) {
          finishScan('WebSocket 连接已断开，扫描终止');
        }
      };
      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch (err) {
          console.error('WebSocket 消息不是合法 JSON，已忽略', err);
          return;
        }
        if (msg.type === 'log') {
          appendToTextField(logField, msg.data);
        }
        if (msg.type === 'nodes' && Array.isArray(msg.data)) {
          ingestNodes(msg.data);
        }
        if (msg.type === 'node') {
          ingestNodes([msg.data]);
        }
        if (msg.type === 'stats') {
          scheduleStatsUi(msg.data);
        }
      };
    });
  }

  function showProgressWithTotal() {
    if (!scanProgress) return;
    scanProgress.max = 100;
    scanProgress.value = 0;
    progressPercent.innerText = '0%';
    progressContainer.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => progressContainer.classList.add('is-open'));
  }

  function hideProgress() {
    progressContainer.classList.remove('is-open');
    progressContainer.setAttribute('aria-hidden', 'true');
    if (scanProgress) scanProgress.value = 0;
    if (progressPercent) progressPercent.innerText = '0%';
  }

  function finishScan(message) {
    if (!isScanning) return;
    isScanning = false;
    isPaused = false;
    setButtonsEnabled(false);
    flushStatsUi();
    flushTypeUi();
    hideProgress();
    if (currentWs) {
      currentWs.close();
      currentWs = null;
    }
    appendToTextField(logField, `[系统] ${message}`);
    logField.flush();
    toast(message);
  }

  const URL_KEY_HINTS = ['host', 'url', 'link', 'hostname', 'target', 'domain', 'website', 'address', 'endpoint'];
  const NOISE_KEY_HINTS = ['permalink', 'referer', 'referrer', 'source', 'from', 'logo', 'icon', 'avatar', 'image', 'screenshot', 'favicon', 'homepage_link'];
  const STRICT_URL_RE = /^[a-z][a-z0-9+.-]*:\/\/[^\s"'<>\\]+$/i;
  const HOST_PORT_RE = /^(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

  function looksLikeTarget(value) {
    const v = String(value || '').trim();
    if (!v || v.length > 2048 || /\s/.test(v)) return false;
    return STRICT_URL_RE.test(v) || HOST_PORT_RE.test(v);
  }

  function targetSpecificity(value) {
    return /:\d{1,5}$/.test(String(value || '').trim()) ? 2 : 1;
  }

  function targetKey(value) {
    let v = String(value || '').trim();
    if (!v) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = 'http://' + v;
    try {
      const u = new URL(v);
      const port = u.port || (u.protocol === 'https:' ? '443' : '80');
      return `${u.hostname.toLowerCase()}:${port}`;
    } catch {
      return null;
    }
  }

  function collectTargetsFromTable(rows, fields, put) {
    const fieldList = Array.isArray(fields) ? fields.map(f => String(f).toLowerCase()) : null;
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const cells = row.filter(cell => typeof cell === 'string' && looksLikeTarget(cell)).map(cell => cell.trim());
      if (cells.length === 0) continue;
      if (fieldList) {
        const picked = [];
        fieldList.forEach((name, i) => {
          if (URL_KEY_HINTS.includes(name) && typeof row[i] === 'string' && looksLikeTarget(row[i])) {
            picked.push(row[i].trim());
          }
        });
        if (picked.length > 0) {
          const best = Math.max(...picked.map(targetSpecificity));
          for (const hit of picked) if (targetSpecificity(hit) === best) put(hit);
          continue;
        }
      }
      const best = Math.max(...cells.map(targetSpecificity));
      put(cells.find(cell => targetSpecificity(cell) === best));
    }
  }

  function walkJson(node, put, strict, depth = 0) {
    if (depth > 8 || node === null || typeof node !== 'object') return;

    if (Array.isArray(node)) {
      if (node.length > 0 && node.every(item => typeof item === 'string')) {
        for (const item of node) if (looksLikeTarget(item)) put(item.trim());
        return;
      }
      for (const item of node) walkJson(item, put, strict, depth + 1);
      return;
    }

    for (const [key, value] of Object.entries(node)) {
      const lowerKey = key.toLowerCase();
      if (NOISE_KEY_HINTS.includes(lowerKey)) continue;

      if (Array.isArray(value) && value.length > 0 && value.every(row => Array.isArray(row))) {
        collectTargetsFromTable(value, node.fields || node.columns || node.header, put);
        continue;
      }

      if (typeof value === 'string') {
        if (!looksLikeTarget(value)) continue;
        if (strict && !URL_KEY_HINTS.includes(lowerKey)) continue;
        put(value.trim());
        continue;
      }

      if (Array.isArray(value)) {
        for (const item of value) walkJson(item, put, strict, depth + 1);
        continue;
      }

      if (value && typeof value === 'object') {
        if (looksLikeTarget(key)) put(key.trim());
        walkJson(value, put, strict, depth + 1);
      }
    }
  }

  function extractUrlsFromJson(obj) {
    const seen = new Map();
    const put = (raw) => {
      const value = String(raw || '').trim();
      const key = targetKey(value);
      if (!key) return;
      const prev = seen.get(key);
      if (!prev || (STRICT_URL_RE.test(value) && !STRICT_URL_RE.test(prev))) seen.set(key, value);
    };
    walkJson(obj, put, true);
    if (seen.size === 0) walkJson(obj, put, false);
    return new Set(seen.values());
  }

  function urlsToText(urlsSet) {
    return Array.from(urlsSet).join('\n');
  }

  const fileInput = document.getElementById('fileInput');
  const selectFileBtn = document.getElementById('selectFileBtn');
  const fileNameDisplay = document.getElementById('fileNameDisplay');
  const fileDropZone = document.getElementById('fileDropZone');

  const FILE_HINT_DEFAULT = '未选择文件';
  const FILE_HINT_DROP = '松开鼠标导入文件';
  const ALLOWED_FILE_RE = /\.(txt|json|jsonl|ndjson)$/i;

  const BARE_TARGET_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:[/?#]|$)|^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?:[/?#]|$)|^\[[0-9a-f:]+\](?::\d{1,5})?(?:[/?#]|$)/i;

  function looksLikeScanTarget(raw) {
    const url = String(raw || "").trim();
    if (!url || url.length > 2048) return false;
    if (/[\s"'<>\\`^{}|]/.test(url.split(/[?#]/)[0])) return false;
    if (/^https?:\/\/[^\s/?#"'<>\\`^{}|]+/i.test(url)) return true;
    return BARE_TARGET_RE.test(url);
  }

  function setFileZoneLocked(locked) {
    if (!fileDropZone) return;
    fileDropZone.classList.toggle('is-disabled', locked);
    fileDropZone.setAttribute('aria-disabled', locked ? 'true' : 'false');
    if (selectFileBtn) selectFileBtn.disabled = locked;
    if (fileInput) fileInput.disabled = locked;
  }

  function hasUserFile() {
    return Boolean(currentFileOriginal) && Boolean(currentFileBlob) && totalUrls > 0 && apiTargets.length === 0;
  }

  function hasPickedFile() {
    return Boolean(currentFileOriginal) || Boolean(currentFileBlob);
  }

  selectFileBtn.addEventListener('click', () => fileInput.click());

  async function importFile(file) {
    if (apiBusy) {
      toast('检索进行中，请稍候');
      return;
    }
    if (!file) {
      fileNameDisplay.innerText = FILE_HINT_DEFAULT;
      currentFileBlob = null;
      currentFileOriginal = null;
      totalUrls = 0;
      refreshInputState();
      return;
    }
    fileNameDisplay.innerText = file.name;
    currentFileOriginal = file;

    const lowerName = file.name.toLowerCase();
    const isJson = lowerName.endsWith('.json') || lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson') || file.type === 'application/json';
    if (!isJson) {
      const text = await file.text();
      totalUrls = text.split(/\r?\n/).filter(looksLikeScanTarget).length;
      if (totalUrls === 0) {
        currentFileBlob = null;
        resetApiState();
        refreshInputState();
        appendToTextField(logField, '[导入失败] 文件中没有可扫描的地址（需要 http(s):// 、域名或 IP）');
        toast('文件中没有可扫描的地址');
        return;
      }
      currentFileBlob = file;
      resetApiState();
      refreshInputState();
      toast(`从 TXT 中提取到 ${totalUrls} 个地址`);
      return;
    }

    const resetJsonFile = (message) => {
      currentFileBlob = null;
      currentFileOriginal = file;
      totalUrls = 0;
      refreshInputState();
      appendToTextField(logField, `[导入失败] ${message}`);
      toast(message);
    };

    try {
      const text = await file.text();
      let parsed = [];
      let obj;
      try {
        obj = JSON.parse(text);
      } catch (parseErr) {
        const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
        const rows = [];
        let broken = 0;
        for (const line of lines) {
          try {
            rows.push(JSON.parse(line));
          } catch {
            broken += 1;
          }
        }
        if (rows.length === 0) {
          resetJsonFile(broken > 0 ? 'JSON 解析失败，请检查文件内容是否为有效 JSON' : '文件内容为空');
          return;
        }
        obj = rows;
      }
      const urlsSet = extractUrlsFromJson(obj);
      if (urlsSet.size === 0) {
        resetJsonFile('JSON 中未找到可用地址，请确认导出时勾选了 host / url / link 字段');
        return;
      }
      const textContent = urlsToText(urlsSet);
      const blob = new Blob([textContent], { type: 'text/plain' });
      currentFileBlob = new File([blob], file.name.replace(/\.(json|jsonl|ndjson)$/i, '.txt'), { type: 'text/plain' });
      totalUrls = urlsSet.size;
      resetApiState();
      refreshInputState();
      appendToTextField(logField, `[导入] 从 JSON 中提取到 ${totalUrls} 个目标`);
      toast(`从 JSON 中提取到 ${totalUrls} 个地址`);
    } catch (err) {
      console.error(err);
      resetJsonFile('读取文件失败，请重新选择');
    }
  }

  fileInput.addEventListener('change', async (e) => {
    if (apiTargets.length > 0) return;
    await importFile(e.target.files[0]);
  });

  if (fileDropZone) {
    let dragDepth = 0;

    const setDragState = (active) => {
      fileDropZone.classList.toggle('is-dragover', active);
      if (active) {
        fileNameDisplay.innerText = FILE_HINT_DROP;
      } else {
        fileNameDisplay.innerText = currentFileOriginal ? currentFileOriginal.name : FILE_HINT_DEFAULT;
      }
    };

    fileDropZone.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      dragDepth += 1;
      setDragState(true);
    });

    fileDropZone.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });

    fileDropZone.addEventListener('dragleave', (e) => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDragState(false);
    });

    fileDropZone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dragDepth = 0;
      setDragState(false);
      if (apiTargets.length > 0) {
        toast('已通过 API 检索获得目标，如需改用文件导入请先清除检索结果');
        return;
      }

      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;

      if (!ALLOWED_FILE_RE.test(file.name)) {
        toast('只支持 .txt 或 .json 文件');
        return;
      }

      await importFile(file);
    });
  }

  ['dragover', 'drop'].forEach((type) => {
    window.addEventListener(type, (e) => {
      if (fileDropZone && (e.target === fileDropZone || fileDropZone.contains(e.target))) return;
      e.preventDefault();
    });
  });

  const apiProviderGroup = document.getElementById('apiProvider');
  const apiKeyField = document.getElementById('apiKey');
  const apiQueryField = document.getElementById('apiQuery');
  const apiSizeField = document.getElementById('apiSize');
  const apiSearchBtn = document.getElementById('apiSearchBtn');
  const apiViewBtn = document.getElementById('apiViewBtn');
  const apiClearBtn = document.getElementById('apiClearBtn');
  const clearFileBtn = document.getElementById('clearFileBtn');
  const apiStatus = document.getElementById('apiStatus');
  const apiTargetsDialog = document.getElementById('apiTargetsDialog');
  const apiTargetsMeta = document.getElementById('apiTargetsMeta');
  const apiTargetsText = document.getElementById('apiTargetsText');
  const apiTargetsCopy = document.getElementById('apiTargetsCopy');
  const apiTargetsClose = document.getElementById('apiTargetsClose');

  const API_PROVIDERS = {
    fofa: {
      name: 'FOFA',
      sizeMax: 10000,
    },
    threatbook: {
      name: '微步在线',
      sizeMax: 2000,
    },
  };
  const API_SIZE_DEFAULT = 100;
  const API_STATUS_DEFAULT = '';

  let apiProviderName = 'fofa';
  let apiTargets = [];
  let apiTargetsProvider = 'fofa';
  let apiTargetsTotal = 0;
  let apiBusy = false;

  function currentApiProvider() {
    const value = apiProviderGroup ? apiProviderGroup.value : 'fofa';
    return API_PROVIDERS[value] ? value : 'fofa';
  }

  function setApiStatus(text) {
    if (!apiStatus) return;
    apiStatus.textContent = text;
    apiStatus.classList.toggle('is-hidden', !text);
  }

  function updateApiViewState() {
    const has = apiTargets.length > 0;
    if (apiViewBtn) apiViewBtn.disabled = !has;
    if (apiClearBtn) apiClearBtn.classList.toggle('is-hidden', !has);
    setFileZoneLocked(has);
    refreshInputState();
  }

  function syncApiProvider() {
    if (apiProviderGroup && !apiProviderGroup.value) {
      apiProviderGroup.value = apiProviderName;
    }
    apiProviderName = currentApiProvider();
    if (apiTargets.length === 0) setApiStatus(API_STATUS_DEFAULT);
  }

  function resetApiState() {
    apiTargets = [];
    apiTargetsTotal = 0;
    updateApiViewState();
    setApiStatus(API_STATUS_DEFAULT);
  }

  function clearApiTargets() {
    if (isScanning) {
      toast('扫描进行中，请先终止再清除');
      return;
    }
    apiTargets = [];
    apiTargetsTotal = 0;
    currentFileBlob = null;
    currentFileOriginal = null;
    totalUrls = 0;
    if (fileNameDisplay) fileNameDisplay.innerText = FILE_HINT_DEFAULT;
    setApiStatus(API_STATUS_DEFAULT);
    appendToTextField(logField, '[检索] 已清除检索结果');
    updateApiViewState();
    toast('已清除检索结果');
  }

  function apiShortfallNote(requested, total, returned) {
    const notes = [];
    const hit = Number.isFinite(total) && total > 0 ? total : 0;
    if (hit > 0 && hit < requested) notes.push(`平台仅命中 ${hit} 条`);
    const fetched = hit > 0 ? Math.min(requested, hit) : requested;
    const dropped = Math.max(0, fetched - returned);
    if (dropped > 0) notes.push(`${dropped} 条不是网页资产或与前项重复，已剔除`);
    return notes.length ? `（${notes.join('；')}）` : '';
  }

  function applyApiTargets(provider, list, meta) {
    const def = API_PROVIDERS[provider] || { name: provider };
    if (list.length === 0) {
      resetApiState();
      setApiStatus(`${def.name} 没有返回可扫描的网页目标，可放宽语句或调整条数后重试。`);
      appendToTextField(logField, `[检索] ${def.name} 没有可用目标`);
      toast('没有可用目标');
      return;
    }

    const info = meta && typeof meta === 'object' ? meta : {};
    const requested = Number.isFinite(info.requested) ? info.requested : list.length;
    const total = Number.isFinite(info.total) ? info.total : 0;
    const returned = Number.isFinite(info.returned) ? info.returned : list.length;

    apiTargets = list.slice();
    apiTargetsProvider = provider;
    apiTargetsTotal = total > 0 ? total : list.length;
    currentFileBlob = new File([apiTargets.join('\n')], `api-${provider}-${Date.now()}.txt`, { type: 'text/plain' });
    currentFileOriginal = null;
    totalUrls = apiTargets.length;
    if (fileNameDisplay) fileNameDisplay.innerText = FILE_HINT_DEFAULT;

    setApiStatus(`已就绪：${def.name} 共 ${apiTargets.length} 个目标${apiShortfallNote(requested, total, returned)}，可直接开始扫描。`);
    appendToTextField(logField, `[检索] ${def.name} 获取到 ${apiTargets.length} 个可用目标`);
    updateApiViewState();
    toast(`检索到 ${apiTargets.length} 个目标`);
  }

  async function searchApiTargets() {
    if (apiBusy) return;
    if (isScanning) {
      toast('扫描进行中，请先终止再检索');
      return;
    }
    if (hasUserFile()) {
      toast('已选择目标文件，如需改用 API 检索请先移除文件');
      return;
    }

    apiProviderName = currentApiProvider();
    const def = API_PROVIDERS[apiProviderName];
    const key = String(apiKeyField ? apiKeyField.value : '').trim();
    const query = String(apiQueryField ? apiQueryField.value : '').trim();
    const parsed = Number.parseInt(String(apiSizeField ? apiSizeField.value : ''), 10);
    const size = Math.min(Math.max(Number.isFinite(parsed) ? parsed : API_SIZE_DEFAULT, 1), def.sizeMax);
    if (apiSizeField) apiSizeField.value = String(size);

    if (!key) {
      toast('请先填写 API Key');
      if (apiKeyField) apiKeyField.focus();
      return;
    }
    if (!query) {
      toast('请先填写搜索语句');
      if (apiQueryField) apiQueryField.focus();
      return;
    }

    apiBusy = true;
    apiTargets = [];
    updateApiViewState();
    if (apiSearchBtn) {
      apiSearchBtn.disabled = true;
      apiSearchBtn.loading = true;
    }
    setApiStatus(`正在向 ${def.name} 检索 ${size} 条…`);

    try {
      const resp = await fetch('/api/targets/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: apiProviderName, key, query, size }),
      });
      let json = null;
      try { json = await resp.json(); } catch (e) {}
      if (!resp.ok || !json || json.error) {
        throw new Error((json && json.error) || `请求失败（HTTP ${resp.status}）`);
      }
      applyApiTargets(apiProviderName, Array.isArray(json.targets) ? json.targets : [], {
        requested: size,
        total: Number(json.total),
        returned: Number(json.returned),
      });
    } catch (err) {
      resetApiState();
      setApiStatus(`检索失败：${err.message}`);
      appendToTextField(logField, `[检索失败] ${err.message}`);
      toast(err.message);
    } finally {
      apiBusy = false;
      if (apiSearchBtn) {
        apiSearchBtn.loading = false;
        apiSearchBtn.disabled = false;
      }
      refreshInputState();
    }
  }

  if (apiProviderGroup) {
    apiProviderGroup.addEventListener('click', (e) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const segment = path.find((node) => node && node.tagName === 'MDUI-SEGMENTED-BUTTON');
      if (segment && segment.selected) {
        e.stopPropagation();
        e.preventDefault();
      }
    }, true);
    apiProviderGroup.addEventListener('change', syncApiProvider);
  }
  if (apiSearchBtn) {
    apiSearchBtn.addEventListener('click', searchApiTargets);
  }
  if (apiSizeField) {
    apiSizeField.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') searchApiTargets();
    });
  }
  if (apiQueryField) {
    apiQueryField.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) searchApiTargets();
    });
  }

  if (apiViewBtn) {
    apiViewBtn.addEventListener('click', () => {
      if (!apiTargets.length) {
        toast('暂无可查看的目标');
        return;
      }
      const def = API_PROVIDERS[apiTargetsProvider] || { name: apiTargetsProvider };
      if (apiTargetsMeta) {
        const hit = apiTargetsTotal > apiTargets.length ? ` · 平台命中 ${apiTargetsTotal}` : '';
        apiTargetsMeta.textContent = `共 ${apiTargets.length} 个目标 · 来源 ${def.name}${hit}`;
      }
      if (apiTargetsText) apiTargetsText.textContent = apiTargets.join('\n');
      if (apiTargetsDialog) apiTargetsDialog.open = true;
    });
  }
  if (apiClearBtn) {
    apiClearBtn.addEventListener('click', clearApiTargets);
  }
  if (clearFileBtn) {
    clearFileBtn.addEventListener('click', async () => {
      if (isScanning) {
        toast('扫描进行中，请先终止再移除文件');
        return;
      }
      if (fileInput) fileInput.value = '';
      await importFile(null);
      appendToTextField(logField, '[文件] 已移除目标文件');
      toast('已移除文件');
    });
  }
  if (apiTargetsClose) {
    apiTargetsClose.addEventListener('click', () => {
      if (apiTargetsDialog) apiTargetsDialog.open = false;
    });
  }
  if (apiTargetsCopy) {
    apiTargetsCopy.addEventListener('click', async () => {
      const text = apiTargets.join('\n');
      if (!text) {
        toast('暂无可复制的目标');
        return;
      }
      const copied = await copyToClipboard(text);
      toast(copied ? '目标已复制' : '复制失败，请在列表内手动选择');
    });
  }

  syncApiProvider();

  async function startScan() {
    if (isScanning) {
      toast('扫描进行中，请稍后');
      return;
    }
    const modeIds = ['subscription', 'html', 'traverse'];
    if (!modeIds.some(id => document.getElementById(id).checked)) {
      toast('请至少选择一种扫描模式');
      return;
    }
    dedupeNodes = document.getElementById('dedupe').checked;

    foundNodes.clear();
    if (logField) logField.value = '';
    if (resultField) resultField.value = '';
    updateStatsUI({ scanned: 0, success: 0, failed: 0, nodes: 0, duplicates: 0 });
    revealStats();
    resetNodeTypes();
    showProgressWithTotal();
    isScanning = true;
    isPaused = false;
    setButtonsEnabled(true);
    pauseBtn.icon = 'pause';
    pauseBtn.textContent = '暂停';
    currentSubUrl = '';
    currentClashUrl = '';
    updateActionState();

    const sessionId = generateSessionId();

    abortController = new AbortController();

    try {
      await connectWebSocket(sessionId);
    } catch (err) {
      console.error('WebSocket 连接失败:', err);
      toast('WebSocket 连接失败: ' + err.message);
      finishScan('WebSocket 连接失败');
      return;
    }

    const formData = new FormData();
    formData.append('file', currentFileBlob);
    formData.append('subscription', document.getElementById('subscription').checked);
    formData.append('html', document.getElementById('html').checked);
    formData.append('traverse', document.getElementById('traverse').checked);
    formData.append('dedupe', document.getElementById('dedupe').checked);
    formData.append('extensions', document.getElementById('extensions').value);
    formData.append('depth', getSliderValue(depthSlider));
    formData.append('timeout', getSliderValue(timeoutSlider));
    formData.append('concurrency', getSliderValue(concurrencySlider));
    formData.append('retry', retryToggle.checked);
    formData.append('retryCount', getSliderValue(retryCountSlider));
    formData.append('retryDelay', getSliderValue(retryDelaySlider));
    formData.append('ignoreSSL', document.getElementById('ignoreSSL').checked);

    try {
      const resp = await fetch(`/scan?sessionId=${encodeURIComponent(sessionId)}`, {
        method: 'POST',
        body: formData,
        signal: abortController.signal
      });
      const json = await resp.json();

      if (json.subUrl) {
        currentSubUrl = json.subUrl;
        currentClashUrl = json.clashUrl || '';
        appendToTextField(logField, `[订阅链接] ${currentSubUrl}`);
        if (currentClashUrl) appendToTextField(logField, `[Clash 配置] ${currentClashUrl}`);
        updateActionState();
      }

      if (!json.success) {
        toast(json.error || '扫描失败');
        appendToTextField(logField, `[错误] ${json.error || '扫描失败'}`);
        finishScan('扫描失败');
        return;
      }
      finishScan('扫描完成');
    } catch (err) {
      if (err.name === 'AbortError') {
        console.log('Fetch 请求被用户中止');
      } else {
        toast(err.message);
        appendToTextField(logField, `[请求错误] ${err.message}`);
        finishScan('请求错误: ' + err.message);
      }
    }
  }

  function togglePause() {
    if (!isScanning) return;
    isPaused = !isPaused;
    if (isPaused) {
      pauseBtn.icon = 'play_arrow';
      pauseBtn.textContent = '继续';
      if (currentWs && currentWs.readyState === WebSocket.OPEN) {
        currentWs.send(JSON.stringify({ type: 'control', action: 'pause' }));
        toast('已发送暂停指令，后端将暂停新任务');
      } else {
        toast('WebSocket 未连接，无法暂停');
      }
    } else {
      pauseBtn.icon = 'pause';
      pauseBtn.textContent = '暂停';
      if (currentWs && currentWs.readyState === WebSocket.OPEN) {
        currentWs.send(JSON.stringify({ type: 'control', action: 'resume' }));
        toast('已发送恢复指令，扫描将继续');
      } else {
        toast('WebSocket 未连接，无法继续');
      }
    }
  }

  function stopScan() {
    if (!isScanning) return;
    if (currentWs && currentWs.readyState === WebSocket.OPEN) {
      currentWs.send(JSON.stringify({ type: 'control', action: 'stop' }));
    }
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    if (currentWs) {
      currentWs.close();
      currentWs = null;
    }
    finishScan('用户终止扫描');
  }

  startBtn.addEventListener('click', startScan);
  pauseBtn.addEventListener('click', togglePause);
  stopBtn.addEventListener('click', stopScan);

  const copyBtn = document.getElementById('copyBtn');
  copyBtn.addEventListener('click', async () => {
    const text = resultField.value;
    if (!text.trim()) {
      toast('暂无节点内容');
      return;
    }
    const copied = await copyToClipboard(text);
    toast(copied ? '已复制到剪贴板' : '复制失败，请手动复制');
  });

  const exportBtn = document.getElementById('exportBtn');
  exportBtn.addEventListener('click', () => {
    const content = resultField.value;
    if (!content.trim()) {
      toast('无数据可导出');
      return;
    }
    const blob = new Blob([content], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    a.download = `nodes_${stamp}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('导出成功');
  });

  const copySubUrlBtn = document.getElementById('copySubUrlBtn');
  copySubUrlBtn.addEventListener('click', async () => {
    if (!currentSubUrl) {
      toast('暂无订阅链接，请先完成一次扫描');
      return;
    }

    const copied = await copyToClipboard(currentSubUrl);
    if (copied) {
      toast('订阅链接已复制');
      return;
    }
    mdui.dialog({
      headline: '复制失败',
      description: `无法自动复制到剪贴板，请手动复制以下链接：\n\n${currentSubUrl}`,
      actions: [{ text: '关闭' }]
    });
  });

  const importClashBtn = document.getElementById('importClashBtn');
  if (importClashBtn) {
    importClashBtn.addEventListener('click', async function() {
      if (!currentClashUrl) {
        toast('暂无 Clash 配置，请先完成一次扫描');
        return;
      }

      window.open(`clash://install-config?url=${encodeURIComponent(currentClashUrl)}`, '_blank');

      const copied = await copyToClipboard(currentClashUrl);
      toast(copied
        ? '已尝试自动导入，同时订阅地址已复制，若未自动弹出请手动添加'
        : '已尝试自动导入，若未弹出请手动复制链接添加');
    });
  }

  const aboutBtn = document.getElementById('aboutBtn');
  const versionDialog = document.getElementById('versionDialog');
  const closeVersionDialog = document.getElementById('closeVersionDialog');
  if (aboutBtn && versionDialog) {
    aboutBtn.addEventListener('click', () => { versionDialog.open = true; });
    if (closeVersionDialog) {
      closeVersionDialog.addEventListener('click', () => {
        versionDialog.open = false;
      });
    }
  }

  const THEME_KEY = 'yidunsao-theme';
  const themeToggle = document.getElementById('themeToggle');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function currentThemeMode() {
    return mdui.getTheme();
  }

  function effectiveTheme() {
    const mode = currentThemeMode();
    if (mode === 'auto') return darkQuery.matches ? 'dark' : 'light';
    return mode;
  }

  function syncThemeIcon() {
    if (!themeToggle) return;
    const isDark = effectiveTheme() === 'dark';
    themeToggle.setAttribute('icon', isDark ? 'light_mode' : 'dark_mode');
    themeToggle.setAttribute('aria-label', isDark ? '切换到浅色模式' : '切换到深色模式');
    themeToggle.setAttribute('title', isDark ? '切换到浅色模式' : '切换到深色模式');
  }

  function applyTheme(mode) {
    mdui.setTheme(mode);
    try { localStorage.setItem(THEME_KEY, mode); } catch (e) {}
    syncThemeIcon();
  }

  if (themeToggle) {
    syncThemeIcon();
    themeToggle.addEventListener('click', () => {
      applyTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
    });
    darkQuery.addEventListener('change', () => {
      if (currentThemeMode() === 'auto') syncThemeIcon();
    });
  }

  setFileZoneLocked(false);
  refreshInputState();
  setButtonsEnabled(false);
})();