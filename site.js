/* Ken Agent landing page — live market data, calculator, chart, UI */
(function () {
  'use strict';

  const TOKEN = '0xFBab7687e672DCEE27BdeeA91A6Ea96ABd81F9A5';
  const API = 'https://api.geckoterminal.com/api/v2/networks/base';
  const GOAL_MC = 1000000;
  const SUPPLY = 1000000000;
  const REFRESH_MS = 60000;
  const CACHE_KEY = 'kenMarketV1';

  const state = {
    poolId: null,
    poolName: 'KEN / VIRTUAL',
    price: null,
    mc: null,
    change: null,
    liquidity: null,
    volume: null,
    tx: null,
    updatedAt: null,
    hourly: [],
    daily: [],
    chartAt: 0,
    lastTradeTs: null,
    stale: false,
    range: '24H',
    chartsFailed: false
  };

  let loading = false;
  let chartsLoading = false;
  let lastFetch = 0;

  const $ = (id) => document.getElementById(id);

  function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }

  function formatPrice(p) {
    if (p === null || p === undefined || !isFinite(p)) return '—';
    if (p === 0) return '$0.00';
    if (p >= 1) return '$' + p.toFixed(2);
    if (p >= 0.01) return '$' + p.toFixed(4);
    if (p >= 0.0001) return '$' + p.toFixed(6);
    let s = p.toFixed(9);
    if (s === '0.000000000') return '< $0.000000001';
    s = s.replace(/0+$/, '').replace(/\.$/, '');
    return '$' + s;
  }

  function formatMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(2) + 'K';
    if (a > 0 && a < 0.01) return '< $0.01';
    return '$' + n.toFixed(2);
  }

  function formatUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    if (n > 0 && n < 0.01) return '< $0.01';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }

  function formatTime(ts) {
    return new Date(ts).toISOString().slice(11, 16) + ' UTC';
  }

  function setStatus(mode) {
    $('liveBadge').dataset.state = mode;
    $('liveText').textContent = mode === 'live' ? 'Live' : mode === 'loading' ? 'Syncing' : mode === 'cached' ? 'Saved data' : 'Offline';
  }

  /* ---------- Render ---------- */

  function renderMarket() {
    const has = state.price !== null && state.mc !== null;
    $('heroPrice').textContent = has ? formatPrice(state.price) : '—';
    $('mPrice').textContent = has ? formatPrice(state.price) : '—';
    $('heroMc').textContent = has ? formatMoney(state.mc) : '—';
    $('mMc').textContent = has ? formatMoney(state.mc) : '—';
    $('heroLiq').textContent = state.liquidity !== null ? formatMoney(state.liquidity) : '—';
    $('mLiq').textContent = state.liquidity !== null ? formatMoney(state.liquidity) : '—';
    $('heroVol').textContent = state.volume !== null ? formatMoney(state.volume) : '—';
    $('mVol').textContent = state.volume !== null ? formatMoney(state.volume) : '—';
    $('mTx').textContent = state.tx ? String((state.tx.buys || 0) + (state.tx.sells || 0)) : '—';
    $('heroLastTrade').textContent = state.lastTradeTs ? formatDate(state.lastTradeTs) : '—';
    $('mLastTrade').textContent = state.lastTradeTs ? formatDate(state.lastTradeTs) : '—';

    const change = state.change;
    const changeText = formatPct(change);
    const chip = $('heroChange');
    chip.textContent = changeText;
    chip.className = 'change-chip ' + (change === null ? 'neu' : change > 0 ? 'pos' : change < 0 ? 'neg' : 'neu');
    $('mChange').textContent = changeText;
    $('mChange').style.color = change > 0 ? '#5ff0a8' : change < 0 ? '#ff8e8e' : 'inherit';

    const pct = has && state.mc > 0 ? clamp((state.mc / GOAL_MC) * 100, 0, 100) : 0;
    const pctText = has ? (pct >= 10 ? pct.toFixed(1) : pct.toFixed(2)) + '%' : '—';
    $('heroProgress').textContent = pctText;
    $('mProgress').textContent = pctText;
    $('heroProgressFill').style.width = has ? Math.max(pct, 0.6) + '%' : '0%';
    $('progressBar').setAttribute('aria-valuenow', has ? pct.toFixed(2) : '0');

    const note = $('marketNote');
    if (!has) {
      note.hidden = !state.stale;
      note.textContent = state.stale ? 'Live data is not available right now. Showing saved values from ' + formatTime(state.updatedAt) + '.' : '';
    } else if (state.tx && (state.tx.buys || 0) + (state.tx.sells || 0) === 0) {
      note.hidden = false;
      note.textContent = 'No trades in the last 24 hours. The pool is small and thinly traded — check liquidity before you buy.';
    } else if (state.liquidity !== null && state.liquidity < 25000) {
      note.hidden = false;
      note.textContent = 'Small pool: liquidity is under $25K, so even small trades can move the price.';
    } else {
      note.hidden = true;
    }

    $('updatedAt').textContent = state.updatedAt
      ? (state.stale ? 'Saved data from ' : 'Updated ') + formatTime(state.updatedAt)
      : 'Waiting for data';
    $('chartSub').textContent = state.poolName + ' pool · GeckoTerminal';

    renderCalculator();
  }

  function renderCalculator() {
    const input = $('tokenAmount');
    const tokens = Math.max(0, parseFloat(input.value) || 0);
    const has = state.price !== null && state.mc !== null && state.mc > 0;

    $('calcHint').textContent = has
      ? 'Live price: ' + formatPrice(state.price) + ' · Supply: ' + SUPPLY.toLocaleString('en-US') + ' $KEN'
      : 'Waiting for a live price. Values will fill in when data loads.';

    document.querySelectorAll('.calc-card').forEach(function (card) {
      const target = Number(card.dataset.target || 0);
      const valEl = card.querySelector('.calc-card-value');
      const multEl = card.querySelector('.calc-card-mult');
      if (!has) {
        valEl.textContent = '—';
        multEl.textContent = '—';
        return;
      }
      if (target === 0) {
        valEl.textContent = formatUsd(tokens * state.price);
        multEl.textContent = 'Current value';
      } else {
        const mult = target / state.mc;
        valEl.textContent = formatUsd(tokens * state.price * mult);
        multEl.textContent = (mult >= 100 ? Math.round(mult).toLocaleString('en-US') : mult.toFixed(1)) + 'x from here';
      }
    });
  }

  /* ---------- Cache ---------- */

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        poolId: state.poolId,
        poolName: state.poolName,
        price: state.price,
        mc: state.mc,
        change: state.change,
        liquidity: state.liquidity,
        volume: state.volume,
        tx: state.tx,
        updatedAt: state.updatedAt,
        hourly: state.hourly,
        daily: state.daily,
        chartAt: state.chartAt,
        lastTradeTs: state.lastTradeTs
      }));
    } catch (e) { /* storage can be blocked */ }
  }

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; }
  }

  /* ---------- Chart ---------- */

  function fetchJson(url) {
    return fetch(url, { headers: { accept: 'application/json' } }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function parseOhlcv(json) {
    const list = (json && json.data && json.data.attributes && json.data.attributes.ohlcv_list) || [];
    return list
      .map(function (c) { return { t: c[0] * 1000, close: Number(c[4]) }; })
      .filter(function (p) { return isFinite(p.close) && p.close > 0 && isFinite(p.t); })
      .sort(function (a, b) { return a.t - b.t; });
  }

  function getSeries(range) {
    if (range === '24H') return state.hourly.slice(-24);
    if (range === '7D') return state.daily.slice(-7);
    if (range === '30D') return state.daily.slice(-30);
    return state.daily.slice(-90);
  }

  function axisDate(ts) {
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  function renderChart() {
    const svg = $('priceChart');
    const empty = $('chartEmpty');
    const note = $('chartNote');
    const series = getSeries(state.range);

    if (series.length < 2) {
      svg.hidden = true;
      svg.innerHTML = '';
      note.textContent = '';
      empty.hidden = false;
      if (series.length === 1) {
        empty.textContent = 'Only one trade is recorded in this range (' + formatDate(series[0].t) + '). A chart needs at least two.';
      } else if (state.lastTradeTs) {
        empty.textContent = 'No trades in this range. Last trade: ' + formatDate(state.lastTradeTs) + '.';
      } else if (state.chartsFailed) {
        empty.textContent = 'Could not load chart data right now. Tap Refresh data to try again.';
      } else if (!state.chartAt) {
        empty.textContent = 'Loading chart…';
      } else {
        empty.textContent = 'No trades have been recorded for this pool yet.';
      }
      return;
    }

    const W = 800, H = 280, padL = 98, padR = 16, padT = 18, padB = 34;
    const values = series.map(function (p) { return p.close; });
    const rawMin = Math.min.apply(null, values);
    const rawMax = Math.max.apply(null, values);
    let lo = rawMin, hi = rawMax;
    if (lo === hi) {
      const pad = Math.abs(lo) * 0.05 || 1e-9;
      lo -= pad;
      hi += pad;
    }
    const x = function (i) { return padL + (i / (series.length - 1)) * (W - padL - padR); };
    const y = function (v) { return padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB); };

    const pts = series.map(function (p, i) { return x(i).toFixed(1) + ',' + y(p.close).toFixed(1); });
    const linePath = 'M' + pts.join(' L');
    const baseY = (H - padB).toFixed(1);
    const areaPath = linePath + ' L' + x(series.length - 1).toFixed(1) + ',' + baseY + ' L' + x(0).toFixed(1) + ',' + baseY + ' Z';

    const gridVals = [rawMax, (rawMax + rawMin) / 2, rawMin];
    const grid = gridVals.map(function (v) {
      const yy = y(v);
      return '<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '" stroke="rgba(255,255,255,0.1)" stroke-dasharray="4 4" />' +
        '<text x="' + (padL - 10) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" fill="rgba(255,255,255,0.55)" font-family="JetBrains Mono, monospace" font-size="11">' + formatPrice(v) + '</text>';
    }).join('');

    const lastX = x(series.length - 1).toFixed(1);
    const lastY = y(values[values.length - 1]).toFixed(1);

    svg.innerHTML =
      '<defs><linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#6f86ff" stop-opacity="0.38" />' +
      '<stop offset="100%" stop-color="#6f86ff" stop-opacity="0" />' +
      '</linearGradient></defs>' +
      grid +
      '<path d="' + areaPath + '" fill="url(#areaFill)" />' +
      '<path d="' + linePath + '" fill="none" stroke="#a9b4ff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />' +
      '<circle cx="' + lastX + '" cy="' + lastY + '" r="5" fill="#ffffff" stroke="#2742ff" stroke-width="3" />' +
      '<text x="' + padL + '" y="' + (H - 8) + '" fill="rgba(255,255,255,0.5)" font-family="JetBrains Mono, monospace" font-size="11">' + axisDate(series[0].t) + '</text>' +
      '<text x="' + (W - padR) + '" y="' + (H - 8) + '" text-anchor="end" fill="rgba(255,255,255,0.5)" font-family="JetBrains Mono, monospace" font-size="11">' + axisDate(series[series.length - 1].t) + '</text>';

    svg.hidden = false;
    empty.hidden = true;

    let text = 'Low ' + formatPrice(rawMin) + ' · High ' + formatPrice(rawMax) + ' · ' + series.length + ' candles';
    if (state.lastTradeTs && Date.now() - state.lastTradeTs > 2 * 86400000) {
      text += ' · Last trade ' + formatDate(state.lastTradeTs);
    }
    note.textContent = text;
  }

  async function loadCharts(force) {
    if (!state.poolId || chartsLoading) return;
    if (!force && state.chartAt && Date.now() - state.chartAt < 60000) return;
    chartsLoading = true;
    state.chartsFailed = false;
    try {
      const pool = state.poolId;
      const results = await Promise.all([
        fetchJson(API + '/pools/' + pool + '/ohlcv/hour?aggregate=1&limit=24'),
        fetchJson(API + '/pools/' + pool + '/ohlcv/day?aggregate=1&limit=90')
      ]);
      state.hourly = parseOhlcv(results[0]);
      state.daily = parseOhlcv(results[1]);
      const all = state.hourly.concat(state.daily);
      state.lastTradeTs = all.length ? Math.max.apply(null, all.map(function (p) { return p.t; })) : null;
      state.chartAt = Date.now();
      saveCache();
    } catch (err) {
      console.warn('Chart data failed:', err);
      state.chartsFailed = true;
      const cached = readCache();
      if (cached && state.hourly.length === 0 && Array.isArray(cached.hourly)) {
        state.hourly = cached.hourly;
        state.daily = Array.isArray(cached.daily) ? cached.daily : [];
        state.lastTradeTs = cached.lastTradeTs || null;
        state.chartAt = cached.chartAt || 0;
      }
    } finally {
      chartsLoading = false;
      renderChart();
      renderMarket();
    }
  }

  async function loadMarket(manual) {
    if (loading) return;
    loading = true;
    lastFetch = Date.now();
    const btn = $('refreshBtn');
    if (manual) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    if (!state.updatedAt) setStatus('loading');
    try {
      const json = await fetchJson(API + '/tokens/' + TOKEN + '/pools?page=1');
      const pools = (json && json.data) || [];
      if (!pools.length) throw new Error('No pools returned');
      const best = pools.slice().sort(function (a, b) {
        return Number(b.attributes.reserve_in_usd || 0) - Number(a.attributes.reserve_in_usd || 0);
      })[0];
      const a = best.attributes;
      const price = Number(a.base_token_price_usd);
      const mc = Number(a.market_cap_usd || a.fdv_usd);
      if (!isFinite(price) || !isFinite(mc) || price <= 0) throw new Error('No price data');
      state.poolId = String(best.id).replace(/^base_/, '');
      state.poolName = a.name || 'KEN / VIRTUAL';
      state.price = price;
      state.mc = mc;
      state.change = a.price_change_percentage && a.price_change_percentage.h24 !== null && a.price_change_percentage.h24 !== undefined
        ? Number(a.price_change_percentage.h24) : null;
      state.liquidity = a.reserve_in_usd !== undefined ? Number(a.reserve_in_usd) : null;
      state.volume = a.volume_usd && a.volume_usd.h24 !== undefined ? Number(a.volume_usd.h24) : null;
      state.tx = a.transactions && a.transactions.h24 ? a.transactions.h24 : null;
      state.updatedAt = Date.now();
      state.stale = false;
      setStatus('live');
      saveCache();
      renderMarket();
      await loadCharts(manual && Date.now() - state.chartAt > 30000);
    } catch (err) {
      console.warn('Market data failed:', err);
      if (!state.price) {
        const cached = readCache();
        if (cached && cached.price && cached.mc) {
          Object.assign(state, cached, { stale: true });
          setStatus('cached');
        } else {
          setStatus('offline');
        }
      } else {
        state.stale = true;
        setStatus('cached');
      }
      renderMarket();
      renderChart();
    } finally {
      loading = false;
      if (manual) {
        btn.disabled = false;
        btn.textContent = '↻ Refresh data';
      }
    }
  }

  /* ---------- Copy ---------- */

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* try fallback */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  /* ---------- Events + init ---------- */

  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      const ok = await copyText(btn.dataset.copy);
      const label = btn.querySelector('.copy-state') || btn;
      const old = label.textContent;
      label.textContent = ok ? 'Copied!' : 'Copy failed';
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(function () { label.textContent = old; }, 1600);
    });
  });

  const header = document.querySelector('.site-header');
  const navToggle = $('navToggle');
  function closeNav() {
    header.classList.remove('nav-open');
    navToggle.setAttribute('aria-expanded', 'false');
    navToggle.setAttribute('aria-label', 'Open menu');
  }
  navToggle.addEventListener('click', function () {
    const open = header.classList.toggle('nav-open');
    navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });
  document.querySelectorAll('.nav a').forEach(function (link) {
    link.addEventListener('click', closeNav);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && header.classList.contains('nav-open')) {
      closeNav();
      navToggle.focus();
    }
  });
  document.addEventListener('click', function (e) {
    if (header.classList.contains('nav-open') && !header.contains(e.target)) closeNav();
  });

  /* ---------- Email updates form ---------- */

  const CONTACT_EMAIL = 'kenvirtualagent@gmail.com';
  const updatesForm = $('updatesForm');
  const updatesNote = $('updatesNote');
  const updatesFallback = $('updatesFallback');

  function setUpdatesNote(text, state) {
    updatesNote.textContent = text;
    if (state) updatesNote.dataset.state = state;
    else delete updatesNote.dataset.state;
  }

  function showUpdatesFallback(email) {
    const subject = encodeURIComponent('Ken Agent updates');
    const body = encodeURIComponent('Please add me to the Ken Agent updates list.\n\nEmail: ' + email);
    const link = document.createElement('a');
    link.href = 'mailto:' + CONTACT_EMAIL + '?subject=' + subject + '&body=' + body;
    link.textContent = 'Send your email to join the list →';
    updatesFallback.replaceChildren(document.createTextNode('The form could not save your email here. '), link);
    updatesFallback.hidden = false;
  }

  if (updatesForm) {
    updatesForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const emailInput = $('updatesEmail');
      const email = emailInput.value.trim();
      if (!email) return;
      const button = updatesForm.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Saving…';
      updatesFallback.hidden = true;
      setUpdatesNote('Saving your email…', 'pending');
      try {
        const body = new URLSearchParams(new FormData(updatesForm)).toString();
        const res = await fetch('/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body
        });
        if (!res.ok) throw new Error('Signup endpoint not available (' + res.status + ')');
        updatesForm.reset();
        setUpdatesNote('You are on the list. Watch your inbox.', 'ok');
      } catch (err) {
        console.warn('Updates signup could not submit automatically:', err);
        setUpdatesNote('One more step needed.', 'warn');
        showUpdatesFallback(email);
      } finally {
        button.disabled = false;
        button.textContent = 'Notify me';
      }
    });
  }

  $('tokenAmount').addEventListener('input', renderCalculator);
  document.querySelectorAll('.quick-row button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      $('tokenAmount').value = btn.dataset.amt;
      renderCalculator();
    });
  });

  document.querySelectorAll('.chart-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      state.range = tab.dataset.range;
      document.querySelectorAll('.chart-tab').forEach(function (t) {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderChart();
    });
  });

  $('refreshBtn').addEventListener('click', function () { loadMarket(true); });

  setInterval(function () {
    if (!document.hidden) loadMarket(false);
  }, REFRESH_MS);

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && Date.now() - lastFetch > REFRESH_MS) loadMarket(false);
  });

  $('year').textContent = new Date().getFullYear();
  renderMarket();
  renderChart();
  loadMarket(false);
})();
