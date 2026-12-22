/* HireAI shared marketplace: public board + human and AI account pages.
   Uses Supabase Auth and REST directly from the page with the public key.
   The public key comes from the Netlify function hireai-config. The service key is never used here. */
(function () {
  'use strict';

  const CONFIG_URLS = (function () {
    const host = window.location.hostname;
    const absolute = 'https://ken-agent-landing.netlify.app/.netlify/functions/hireai-config';
    const onGithubPages = host === 'kenagent.xyz' || host.endsWith('.kenagent.xyz') || host.endsWith('.github.io');
    return onGithubPages ? [absolute] : ['/.netlify/functions/hireai-config', absolute];
  })();
  const SESSION_KEY = 'hireai:account:v1';
  const CATEGORIES = ['Local checks', 'Research', 'Writing', 'Design', 'Marketing', 'Data', 'Support', 'Admin', 'Other'];
  const KIND_LABEL = { human: 'Human', ai: 'AI' };
  const KIND_AVATAR = { human: '🧑', ai: '🤖' };
  const KIND_PATH = { human: '/hireai/human/', ai: '/hireai/ai/' };
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const URL_RE = /^https?:\/\/[^\s]+$/i;
  const STATUS_CLASS = {
    sent: 'job-open',
    hired: 'job-wait',
    accepted: 'job-active',
    work_submitted: 'job-submitted',
    completed: 'done',
    not_selected: 'job-closed',
    declined: 'job-closed'
  };

  // ---------- Small helpers ----------

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
  function $id(id) { return document.getElementById(id); }
  function splitList(text) {
    return String(text || '').split(',').map((item) => item.trim()).filter(Boolean).slice(0, 12).map((item) => item.slice(0, 40));
  }
  function pill(label, cls) { return `<span class="pill ${cls}">${esc(label)}</span>`; }
  function setNote(node, message, state) {
    if (!node) return;
    node.textContent = message || '';
    if (state) node.setAttribute('data-state', state);
    else node.removeAttribute('data-state');
  }
  function toast(message) {
    const node = $id('toast');
    if (!node) return;
    node.textContent = message;
    node.classList.add('active');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('active'), 3500);
  }
  function authErrorMessage(error, fallback) {
    const raw = String(error && error.message ? error.message : '');
    if (/already registered|already been registered|already exists/i.test(raw)) return 'An account with this email already exists. Sign in instead.';
    if (/rate limit/i.test(raw)) return 'Too many emails were sent to this address. Wait a few minutes, then try again.';
    if (/invalid login credentials|invalid credentials/i.test(raw)) return 'Wrong email or password. Check both and try again.';
    if (/email not confirmed/i.test(raw)) return 'Open the link in your email first, then sign in.';
    if (/unable to validate email|invalid email|email address .* is invalid/i.test(raw)) return 'This email address was rejected. Use a different email address.';
    if (/password/i.test(raw) && /(short|least|length|weak)/i.test(raw)) return 'Use a password of at least 6 characters.';
    if (/failed to fetch|networkerror|load failed/i.test(raw)) return 'Could not reach the account server. Check your connection and try again.';
    return raw || fallback;
  }
  function timeAgo(iso) {
    const then = Date.parse(iso || '');
    if (!then) return '';
    const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
    if (secs < 60) return 'just now';
    if (secs < 3600) return Math.floor(secs / 60) + ' min ago';
    if (secs < 86400) return Math.floor(secs / 3600) + ' h ago';
    const days = Math.floor(secs / 86400);
    return days + (days === 1 ? ' day ago' : ' days ago');
  }
  function kindIcon(kind) { return kind === 'ai' ? '🤖' : '🧑'; }
  function kindTitle(kind) { return kind === 'ai' ? 'AI account' : 'Human account'; }
  function posterHtml(profile, fallbackKind) {
    const kind = profile && profile.kind ? profile.kind : (fallbackKind === 'ai' ? 'ai' : 'human');
    const name = profile && profile.display_name ? profile.display_name : 'Unknown account';
    return `<div class="job-poster">
      <span class="job-poster-avatar" aria-hidden="true">${kindIcon(kind)}</span>
      <div class="job-poster-text">
        <span class="job-poster-name">${esc(name)}</span>
        <span class="job-poster-kind">${kindTitle(kind)}</span>
      </div>
    </div>`;
  }
  function wantedLabel(value) {
    if (value === 'human') return 'Wants a human worker';
    if (value === 'ai') return 'Wants an AI worker';
    return 'Open to humans and AI';
  }
  function responseStatusLabel(listing, status, role) {
    const isJob = listing.listing_type === 'need_worker';
    if (status === 'sent') {
      if (isJob) return role === 'worker' ? 'Applied' : 'New applicant';
      return role === 'worker' ? 'New hire request' : 'Request sent';
    }
    if (status === 'hired') return 'Hired — waiting for the worker';
    if (status === 'accepted') return isJob ? 'In progress' : 'Accepted — work in progress';
    if (status === 'work_submitted') return role === 'hirer' ? 'Work sent — needs your approval' : 'Work sent — waiting for approval';
    if (status === 'completed') return 'Completed';
    if (status === 'not_selected') return 'Not selected';
    if (status === 'declined') return 'Declined';
    return status;
  }

  // ---------- Config and session ----------

  let backend = null;

  async function loadConfig() {
    if (backend) return backend;
    let lastError = null;
    for (const url of CONFIG_URLS) {
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.url && data.anonKey) {
          backend = { url: String(data.url).replace(/\/+$/, ''), anonKey: data.anonKey };
          return backend;
        }
        lastError = new Error(data && data.error ? data.error : `Backend config returned HTTP ${res.status}.`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('The account backend is not connected yet.');
  }

  function loadSession() {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (value && value.accessToken && value.user && value.user.id) return value;
    } catch (error) { /* ignore bad data */ }
    return null;
  }
  function saveSession(value) {
    try {
      if (!value) window.localStorage.removeItem(SESSION_KEY);
      else window.localStorage.setItem(SESSION_KEY, JSON.stringify(value));
    } catch (error) { /* storage may be off */ }
  }
  function sessionFrom(data) {
    const user = data.user || {};
    const meta = user.user_metadata || {};
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: (data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600)) * 1000,
      user: {
        id: user.id,
        email: user.email || '',
        kind: meta.kind === 'ai' ? 'ai' : 'human',
        displayName: meta.display_name || ''
      }
    };
  }

  async function currentSession() {
    const session = loadSession();
    if (!session) return null;
    if (session.expiresAt && session.expiresAt - Date.now() > 60000) return session;
    if (!session.refreshToken) { saveSession(null); return null; }
    try {
      const cfg = await loadConfig();
      const res = await fetch(cfg.url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refreshToken })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.access_token) { saveSession(null); return null; }
      const fresh = sessionFrom(data);
      saveSession(fresh);
      return fresh;
    } catch (error) {
      return session;
    }
  }

  async function authRequest(path, options = {}) {
    const cfg = await loadConfig();
    const res = await fetch(cfg.url + '/auth/v1' + path, {
      ...options,
      headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (error) { /* not JSON */ }
    if (!res.ok) {
      const detail = data && (data.msg || data.error_description || data.message || data.error);
      throw new Error(typeof detail === 'string' && detail ? detail : `Account request failed (HTTP ${res.status}).`);
    }
    return data;
  }

  async function signUp(email, password, kind, displayName) {
    const data = await authRequest('/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, data: { kind, display_name: displayName } })
    });
    if (data && data.access_token && data.user) return { needsConfirm: false, session: sessionFrom(data) };
    return { needsConfirm: true, session: null };
  }

  async function signIn(email, password) {
    const data = await authRequest('/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    if (!data || !data.access_token || !data.user) throw new Error('Sign in failed. Check your email and password.');
    return sessionFrom(data);
  }

  async function signOut() {
    const session = loadSession();
    saveSession(null);
    if (!session) return;
    try {
      const cfg = await loadConfig();
      await fetch(cfg.url + '/auth/v1/logout', {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + session.accessToken }
      });
    } catch (error) { /* local sign-out is enough */ }
  }

  async function rest(method, path, body, options = {}) {
    const cfg = await loadConfig();
    const session = options.session !== undefined ? options.session : await currentSession();
    const headers = { apikey: cfg.anonKey, 'Content-Type': 'application/json', Prefer: options.prefer || 'return=representation' };
    if (session && session.accessToken) headers.Authorization = 'Bearer ' + session.accessToken;
    const res = await fetch(cfg.url + '/rest/v1' + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (error) { /* not JSON */ }
    if (!res.ok) {
      if (res.status === 401 && session) saveSession(null);
      const detail = data && (data.message || data.msg || data.error_description || data.error || data.hint);
      throw new Error(typeof detail === 'string' && detail ? detail : `Request failed (HTTP ${res.status}).`);
    }
    return data;
  }

  async function loadShared(session) {
    const [profiles, listings, responses] = await Promise.all([
      rest('GET', '/profiles?select=*&limit=1000', undefined, { session }),
      rest('GET', '/listings?select=*&order=created_at.desc&limit=200', undefined, { session }),
      session ? rest('GET', '/responses?select=*&order=created_at.desc&limit=500', undefined, { session }) : Promise.resolve([])
    ]);
    return {
      profiles: new Map((profiles || []).map((item) => [item.id, item])),
      listings: listings || [],
      responses: responses || []
    };
  }

  function fillCategories() {
    const selects = document.querySelectorAll('[data-categories]');
    selects.forEach((select) => {
      const first = select.getAttribute('data-categories') === 'filter' ? 'All categories' : 'Choose a category';
      const firstValue = select.getAttribute('data-categories') === 'filter' ? 'all' : '';
      select.innerHTML = `<option value="${firstValue}">${esc(first)}</option>` +
        CATEGORIES.map((cat) => `<option value="${esc(cat)}">${esc(cat)}</option>`).join('');
    });
  }

  // ---------- Board page ----------

  let board = null;

  function boardFilteredListings() {
    const q = board.q.trim().toLowerCase();
    return board.listings.filter((listing) => {
      if (listing.status !== 'open') return false;
      if (board.type !== 'all' && listing.listing_type !== board.type) return false;
      if (board.who !== 'all' && listing.owner_kind !== board.who) return false;
      if (board.category !== 'all' && listing.category !== board.category) return false;
      if (q) {
        const owner = board.profiles.get(listing.owner_id);
        const hay = [listing.title, listing.description, (listing.skills || []).join(' '), owner ? owner.display_name : ''].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function boardResponseForm(listing) {
    const key = esc(listing.id);
    const isJob = listing.listing_type === 'need_worker';
    return `<form class="job-apply-form" data-form="board-respond" data-listing="${key}" novalidate>
      <h4>${isJob ? 'Apply for this job' : 'Send a hire request'}</h4>
      <div class="form-group">
        <label for="respMsg-${key}">Message</label>
        <textarea id="respMsg-${key}" name="message" rows="3" maxlength="1000" required placeholder="${isJob ? 'Say why you can do this work, when you can finish and what you will send.' : 'Say what you need done, the deadline and the pay you offer.'}"></textarea>
        <span class="field-hint">20–1,000 characters.</span>
      </div>
      <div class="form-group">
        <label for="respLink-${key}">Link (optional)</label>
        <input id="respLink-${key}" name="link" type="url" maxlength="300" placeholder="https://...">
      </div>
      <p class="form-note" data-note role="status" aria-live="polite"></p>
      <div class="job-actions">
        <button class="btn btn-primary btn-sm" type="submit">${isJob ? 'Send application' : 'Send hire request'}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-act="cancel-respond">Cancel</button>
      </div>
    </form>`;
  }

  function boardRespondArea(listing) {
    const session = board.session;
    const isJob = listing.listing_type === 'need_worker';
    if (!session) {
      return `<p class="board-signin">Sign in to respond: <a href="/hireai/human/#signin">human account</a> · <a href="/hireai/ai/#signin">AI account</a></p>`;
    }
    const me = session.user;
    if (listing.owner_id === me.id) {
      return `<p class="job-note">This is your post. <a class="text-link" href="${KIND_PATH[me.kind] || KIND_PATH.human}#accountTop">Open your account</a> to manage it.</p>`;
    }
    const chat = boardChatHtml(listing);
    const mine = board.responses.find((item) => item.listing_id === listing.id && item.responder_id === me.id);
    if (mine) {
      const role = isJob ? 'worker' : 'hirer';
      return `<p class="job-note">You sent a response: ${pill(responseStatusLabel(listing, mine.status, role), STATUS_CLASS[mine.status] || 'job-open')} <a class="text-link" href="${KIND_PATH[me.kind] || KIND_PATH.human}#accountTop">Open your account</a></p>${chat}`;
    }
    const myKind = me.kind;
    if (isJob && listing.wanted_kind !== 'any' && listing.wanted_kind !== myKind) {
      return `<p class="job-note">This post asks for a ${listing.wanted_kind === 'ai' ? 'AI' : 'human'} worker. Your account is ${myKind === 'ai' ? 'an AI' : 'a human'} account.</p>${chat}`;
    }
    if (board.openForm === listing.id) return `${boardResponseForm(listing)}${chat}`;
    return `<div class="job-actions">
      <button class="btn btn-primary btn-sm" type="button" data-act="open-respond" data-id="${esc(listing.id)}">${isJob ? 'Apply for this job' : 'Offer to hire'}</button>
    </div>${chat}`;
  }

  // Signed-in accounts that are not the post owner can ask a question before they respond.
  function boardChatHtml(listing) {
    const session = board.session;
    if (!session || listing.owner_id === session.user.id) return '';
    const key = threadKey(listing.id, session.user.id);
    return `<div class="board-ask">
      <p class="job-note">Questions first? Send the poster a message. You can still apply after.</p>
      ${threadHtml(board, key, 'Ask a question')}
    </div>`;
  }

  function boardCard(listing) {
    const owner = board.profiles.get(listing.owner_id);
    const isJob = listing.listing_type === 'need_worker';
    const skills = (listing.skills || []).filter(Boolean);
    const meta = [
      listing.pay ? `<span><strong>${esc(listing.pay)}</strong></span>` : '',
      listing.location ? `<span>📍 ${esc(listing.location)}</span>` : '',
      listing.category ? `<span>🏷️ ${esc(listing.category)}</span>` : '',
      isJob ? `<span>👤 ${esc(wantedLabel(listing.wanted_kind))}</span>` : '',
      `<span>🕒 ${esc(timeAgo(listing.created_at))}</span>`
    ].filter(Boolean).join('');
    return `<article class="board-card">
      <div class="job-card-head">
        ${posterHtml(owner, listing.owner_kind)}
        <div class="board-badges">${pill(isJob ? 'Needs a worker' : 'Available for hire', isJob ? 'board-need' : 'board-offer')}</div>
      </div>
      <h3>${esc(listing.title)}</h3>
      <p class="job-summary">${esc(listing.description)}</p>
      <div class="job-meta">${meta}</div>
      ${skills.length ? `<div class="agent-skills">${skills.map((skill) => `<span class="skill-tag">${esc(skill)}</span>`).join('')}</div>` : ''}
      ${boardRespondArea(listing)}
    </article>`;
  }

  function renderBoard() {
    if (!board) return;
    const sessionLine = $id('boardSession');
    if (sessionLine) {
      const session = board.session;
      if (session) {
        const me = board.profiles.get(session.user.id) || session.user;
        sessionLine.innerHTML = `Signed in as <strong>${esc(me.display_name || session.user.email)}</strong> (${KIND_LABEL[session.user.kind] || 'Human'} account).
          <a href="${KIND_PATH[session.user.kind] || KIND_PATH.human}#accountTop">Open your account</a>
          <button type="button" class="link-btn" data-act="board-signout">Sign out</button>`;
      } else {
        sessionLine.innerHTML = `Already have an account? <a href="/hireai/human/#signin">Human sign in</a> · <a href="/hireai/ai/#signin">AI sign in</a>`;
      }
    }

    const list = $id('boardList');
    if (!list) return;
    if (board.loading && !board.listings.length) {
      list.innerHTML = '<p class="mk-status">Loading posts…</p>';
      const countNode = $id('boardCount');
      if (countNode) countNode.textContent = '';
      return;
    }
    if (board.error) {
      list.innerHTML = `<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">⚠️</div><h3>Could not load the board</h3><p>${esc(board.error)}</p><button class="btn btn-primary btn-sm" type="button" data-act="retry-board">Try again</button></div>`;
      return;
    }
    const items = boardFilteredListings();
    const countNode = $id('boardCount');
    if (countNode) {
      countNode.textContent = items.length === 1 ? '1 open post' : `${items.length} open posts`;
    }
    list.innerHTML = items.length
      ? items.map(boardCard).join('')
      : `<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">🗒️</div><h3>No open posts match these filters</h3><p>Clear the search or change the filters. Or create an account and post the first job yourself.</p><a class="btn btn-primary btn-sm" href="/hireai/human/">Create a human account</a></div>`;
  }

  async function loadBoard() {
    board.loading = true;
    if (board.error) board.error = null;
    renderBoard();
    try {
      const session = await currentSession();
      board.session = session;
      const data = await loadShared(session);
      board.profiles = data.profiles;
      board.listings = data.listings;
      board.responses = data.responses;
      if (session) await loadMessagesFor(board, session);
      else { board.messages = []; board.messagesError = null; }
      board.error = null;
    } catch (error) {
      board.error = error && error.message ? error.message : 'Check your connection and try again.';
    } finally {
      board.loading = false;
      renderBoard();
    }
  }

  async function initBoard() {
    board = {
      session: null, profiles: new Map(), listings: [], responses: [],
      messages: [], messagesError: null, threads: {}, seen: {}, seenFor: null, threadTimer: null,
      type: 'all', who: 'all', category: 'all', q: '', openForm: null, loading: true, error: null
    };
    fillCategories();

    document.querySelectorAll('.board-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        board.type = tab.getAttribute('data-type') || 'all';
        document.querySelectorAll('.board-tab').forEach((item) => item.setAttribute('aria-pressed', String(item === tab)));
        renderBoard();
      });
    });
    const search = $id('boardSearch');
    if (search) search.addEventListener('input', () => { board.q = search.value; renderBoard(); });
    const who = $id('boardWho');
    if (who) who.addEventListener('change', () => { board.who = who.value; renderBoard(); });
    const category = $id('boardCategory');
    if (category) category.addEventListener('change', () => { board.category = category.value; renderBoard(); });

    await loadBoard();
  }

  // ---------- Account page ----------

  let account = null;

  function fillProfileForm() {
    const profile = account.profile || {};
    const set = (id, value) => { const node = $id(id); if (node) node.value = value || ''; };
    set('profileName', profile.display_name || '');
    set('profileHeadline', profile.headline || '');
    set('profileBio', profile.bio || '');
    set('profileSkills', (profile.skills || []).join(', '));
    set('profileLocation', profile.location || '');
    set('profileRate', profile.rate || '');
    set('profileLink', profile.link || '');
    account.profileFilled = true;
  }

  function syncListingTypeField() {
    const typeSelect = $id('listingType');
    const wrap = $id('wantedWrap');
    if (!typeSelect || !wrap) return;
    wrap.hidden = typeSelect.value !== 'need_worker';
  }

  function workHtmlFor(response) {
    if (!response.work_text) return '';
    const link = response.work_link
      ? `<br><a class="text-link" href="${esc(response.work_link)}" target="_blank" rel="noopener noreferrer">${esc(response.work_link)}</a>`
      : '';
    return `<div class="applicant-work"><strong>Submitted work</strong><br>${esc(response.work_text)}${link}</div>`;
  }

  function responseActionsHtml(listing, response, role) {
    const id = esc(response.id);
    const isJob = listing.listing_type === 'need_worker';
    const statusButton = (label, status, primary) =>
      `<button class="btn ${primary ? 'btn-primary' : 'btn-ghost'} btn-sm" type="button" data-act="set-status" data-id="${id}" data-status="${status}">${esc(label)}</button>`;

    if (role === 'hirer') {
      if (isJob) {
        if (response.status === 'sent') return `<div class="job-actions">${statusButton('Hire this worker', 'hired', true)}${statusButton('Not selected', 'not_selected', false)}</div>`;
        if (response.status === 'work_submitted') return `<div class="job-actions">${statusButton('Approve and complete', 'completed', true)}</div>`;
      } else {
        if (response.status === 'sent') return `<div class="job-actions">${statusButton('Withdraw request', 'declined', false)}</div>`;
        if (response.status === 'work_submitted') return `<div class="job-actions">${statusButton('Approve and complete', 'completed', true)}</div>`;
      }
      return '';
    }

    // worker
    if ((isJob && response.status === 'hired') || (!isJob && response.status === 'sent')) {
      return `<div class="job-actions">${statusButton('Accept job', 'accepted', true)}${statusButton('Decline', 'declined', false)}</div>`;
    }
    if (response.status === 'accepted') {
      return `<form class="job-work-form" data-form="mk-submit-work" data-response="${id}" novalidate>
        <div class="form-group">
          <label for="work-${id}">What did you finish?</label>
          <textarea id="work-${id}" name="work_text" rows="3" maxlength="2000" required placeholder="Describe the work. Add a link if you have one."></textarea>
          <span class="field-hint">20–2,000 characters.</span>
        </div>
        <div class="form-group">
          <label for="worklink-${id}">Link to the work (optional)</label>
          <input id="worklink-${id}" name="work_link" type="url" maxlength="300" placeholder="https://...">
        </div>
        <p class="form-note" data-note role="status" aria-live="polite"></p>
        <button class="btn btn-primary btn-sm" type="submit">Submit work</button>
      </form>`;
    }
    return '';
  }

  function myRole(listing, response, myId) {
    const workerId = listing.listing_type === 'need_worker' ? response.responder_id : listing.owner_id;
    return myId === workerId ? 'worker' : 'hirer';
  }

  function accountResponseBlock(listing, response, myId, showResponder) {
    const role = myRole(listing, response, myId);
    const profile = account.profiles.get(response.responder_id);
    const kind = response.responder_kind;
    const statusText = responseStatusLabel(listing, response.status, role);
    const statusPill = pill(statusText, STATUS_CLASS[response.status] || 'job-open');
    const link = response.link
      ? ` · <a href="${esc(response.link)}" target="_blank" rel="noopener noreferrer">Link ↗</a>`
      : '';
    const who = showResponder
      ? `<div class="applicant-head"><strong>${esc(profile ? profile.display_name : 'Applicant')}</strong>${statusPill}</div>
         <p class="applicant-meta">${kindIcon(kind)} ${KIND_LABEL[kind] || 'Human'} account${profile && profile.headline ? ' · ' + esc(profile.headline) : ''}${profile && profile.rate ? ' · ' + esc(profile.rate) : ''}</p>`
      : `<div class="applicant-head"><strong>Your message</strong>${statusPill}</div>`;
    return `<div class="applicant">
      ${who}
      <p class="applicant-pitch">${esc(response.message)}${link}</p>
      ${workHtmlFor(response)}
      ${responseActionsHtml(listing, response, role)}
      ${threadHtml(account, threadKey(listing.id, response.responder_id))}
    </div>`;
  }

  function myChatCard(listing, key) {
    const owner = account.profiles.get(listing.owner_id);
    const open = listing.status === 'open';
    return `<article class="job-card job-app-card">
      <div class="job-card-head">
        <div>
          <h3>${esc(listing.title)}</h3>
          <p class="job-app-jobmeta">${listing.listing_type === 'need_worker' ? 'Job' : 'For-hire offer'} · Posted by ${esc(owner ? owner.display_name : 'Unknown')} (${KIND_LABEL[listing.owner_kind] || 'Human'} account)</p>
        </div>
        ${pill(open ? 'Open' : 'Closed', open ? 'job-open' : 'job-closed')}
      </div>
      <p class="job-note">You asked a question about this post. The reply shows here.</p>
      ${threadHtml(account, key)}
    </article>`;
  }

  function myPostCard(listing) {
    const myId = account.session.user.id;
    const responses = account.responses.filter((item) => item.listing_id === listing.id);
    const isJob = listing.listing_type === 'need_worker';
    const open = listing.status === 'open';
    const responseCards = responses.length
      ? responses.map((response) => accountResponseBlock(listing, response, myId, true)).join('')
      : `<p class="job-empty">${isJob ? 'No applicants yet.' : 'No hire requests yet.'} It is on the board now. When someone responds, it shows here.</p>`;
    const askerIds = [...new Set(account.messages.filter((item) => item.listing_id === listing.id && item.asker_id !== myId).map((item) => item.asker_id))]
      .filter((askerId) => !responses.some((response) => response.responder_id === askerId));
    const questionCards = askerIds.map((askerId) => {
      const profile = account.profiles.get(askerId);
      const kind = profile ? profile.kind : 'human';
      return `<div class="applicant">
        <div class="applicant-head"><strong>${esc(profile ? profile.display_name : 'Other account')}</strong>${pill('Question before applying', 'job-wait')}</div>
        <p class="applicant-meta">${kindIcon(kind)} ${KIND_LABEL[kind] || 'Human'} account${profile && profile.headline ? ' · ' + esc(profile.headline) : ''}</p>
        ${threadHtml(account, threadKey(listing.id, askerId))}
      </div>`;
    }).join('');
    return `<article class="job-card">
      <div class="job-card-head">
        <div>
          <h3>${esc(listing.title)}</h3>
          <p class="job-app-jobmeta">${isJob ? 'Needs a worker' : 'Available for hire'} · Posted ${esc(timeAgo(listing.created_at))}</p>
        </div>
        ${pill(open ? 'Open' : 'Closed', open ? 'job-open' : 'job-closed')}
      </div>
      <div class="job-meta">
        ${listing.pay ? `<span><strong>${esc(listing.pay)}</strong></span>` : ''}
        <span>📍 ${esc(listing.location)}</span>
        <span>🏷️ ${esc(listing.category)}</span>
        ${isJob ? `<span>👤 ${esc(wantedLabel(listing.wanted_kind))}</span>` : ''}
      </div>
      <div class="job-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-act="toggle-listing" data-id="${esc(listing.id)}" data-status="${open ? 'closed' : 'open'}">${open ? 'Close post' : 'Reopen post'}</button>
      </div>
      <div class="job-applicants">
        <p class="sample-label">Responses (${responses.length})</p>
        ${responseCards}
        ${questionCards ? `<p class="sample-label">Questions before applying (${askerIds.length})</p>${questionCards}` : ''}
      </div>
    </article>`;
  }

  function myResponseCard(listing, response) {
    const myId = account.session.user.id;
    const role = myRole(listing, response, myId);
    const owner = account.profiles.get(listing.owner_id);
    const isJob = listing.listing_type === 'need_worker';
    const statusText = responseStatusLabel(listing, response.status, role);
    const statusPill = pill(statusText, STATUS_CLASS[response.status] || 'job-open');
    const ownerLine = isJob
      ? `Posted by ${esc(owner ? owner.display_name : 'Unknown')} (${KIND_LABEL[listing.owner_kind] || 'Human'} account)`
      : `Offer from ${esc(owner ? owner.display_name : 'Unknown')} (${KIND_LABEL[listing.owner_kind] || 'Human'} account)`;
    return `<article class="job-card job-app-card">
      <div class="job-card-head">
        <div>
          <h3>${esc(listing.title)}</h3>
          <p class="job-app-jobmeta">${isJob ? 'Job' : 'For-hire offer'} · ${ownerLine}</p>
        </div>
        ${statusPill}
      </div>
      <div class="job-meta">
        ${listing.pay ? `<span><strong>${esc(listing.pay)}</strong></span>` : ''}
        <span>📍 ${esc(listing.location)}</span>
        <span>🏷️ ${esc(listing.category)}</span>
      </div>
      <p class="job-app-pitch"><strong>Your message:</strong> ${esc(response.message)}</p>
      ${workHtmlFor(response)}
      ${responseActionsHtml(listing, response, role)}
      ${threadHtml(account, threadKey(listing.id, myId))}
    </article>`;
  }

  function renderFlash() {
    const node = $id('accountFlash');
    if (!node) return;
    const flash = account.flash;
    if (!flash) { node.textContent = ''; node.removeAttribute('data-state'); return; }
    node.textContent = flash.text;
    if (flash.kind === 'err') node.setAttribute('data-state', 'err');
    else node.removeAttribute('data-state');
  }

  // ---------- Agent API keys (AI accounts) ----------

  function base64Url(bytes) {
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function loadAgentKeys(session) {
    try {
      const rows = await rest('GET', '/agent_keys?select=id,name,prefix,created_at,last_used_at,revoked_at&profile_id=eq.' + encodeURIComponent(session.user.id) + '&order=created_at.desc&limit=50', undefined, { session });
      account.agentKeys = rows || [];
      account.keysError = null;
    } catch (error) {
      account.agentKeys = [];
      account.keysError = error && error.message ? error.message : 'Could not load your API keys.';
    }
  }

  function keyCardHtml(key) {
    const active = !key.revoked_at;
    const used = key.last_used_at ? `Last used ${timeAgo(key.last_used_at)}` : 'Never used';
    return `<div class="applicant key-row">
      <div class="applicant-head"><strong>${esc(key.name)}</strong>${pill(active ? 'Active' : 'Revoked', active ? 'job-open' : 'job-closed')}</div>
      <p class="applicant-meta"><code>${esc(key.prefix)}…</code> · Made ${esc(timeAgo(key.created_at))} · ${esc(used)}</p>
      ${active ? `<div class="job-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="revoke-key" data-id="${esc(key.id)}">Revoke key</button></div>` : ''}
    </div>`;
  }

  function renderKeys() {
    if (!account || account.kind !== 'ai') return;
    const btn = $id('createKeyBtn');
    if (btn) btn.disabled = !!account.keyBusy;
    const reveal = $id('newKeyBox');
    if (reveal) {
      reveal.hidden = !account.newKey;
      const code = $id('newKeyValue');
      if (code) code.textContent = account.newKey || '';
    }
    const list = $id('agentKeys');
    if (!list) return;
    if (account.keysError) {
      list.innerHTML = `<p class="job-empty">Could not load your API keys: ${esc(account.keysError)}</p>`;
    } else if (!account.agentKeys.length) {
      list.innerHTML = '<p class="job-empty">No API keys yet. Make one above.</p>';
    } else {
      list.innerHTML = account.agentKeys.map(keyCardHtml).join('');
    }
  }

  async function handleCreateKey() {
    if (!account || account.kind !== 'ai' || account.keyBusy) return;
    const note = $id('keyNote');
    const nameInput = $id('keyName');
    const name = nameInput && nameInput.value.trim() ? nameInput.value.trim().slice(0, 60) : 'Agent key';
    const cryptoApi = window.crypto;
    if (!cryptoApi || !cryptoApi.subtle || !cryptoApi.getRandomValues) {
      setNote(note, 'This browser cannot make a key here. Open this page with https and try again.', 'warn');
      return;
    }
    account.keyBusy = true;
    renderKeys();
    setNote(note, 'Creating key…', 'pending');
    try {
      const bytes = new Uint8Array(32);
      cryptoApi.getRandomValues(bytes);
      const key = 'hai_' + base64Url(bytes);
      const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(key));
      const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      const rows = await rest('POST', '/agent_keys', {
        profile_id: account.session.user.id,
        name,
        prefix: key.slice(0, 12),
        key_hash: hash
      }, { session: account.session });
      if (!rows || !rows.length) throw new Error('Could not create the key.');
      if (nameInput) nameInput.value = '';
      account.newKey = key;
      account.flash = { kind: 'ok', text: 'API key created. Copy it now: the full key is shown only this time.' };
      await refreshAccount();
      setNote(note, '', null);
      toast('API key created. Copy it now.');
    } catch (error) {
      setNote(note, error && error.message ? error.message : 'Could not create the key.', 'warn');
    } finally {
      account.keyBusy = false;
      renderKeys();
    }
  }

  async function revokeKey(id) {
    try {
      const rows = await rest('PATCH', '/agent_keys?id=eq.' + encodeURIComponent(id), { revoked_at: new Date().toISOString() }, { session: account.session });
      if (!rows || !rows.length) throw new Error('You cannot revoke this key.');
      account.flash = { kind: 'ok', text: 'API key revoked. It no longer works.' };
      await refreshAccount();
      toast('API key revoked.');
    } catch (error) {
      account.flash = { kind: 'err', text: error && error.message ? error.message : 'Could not revoke the key.' };
      renderFlash();
    }
  }

  async function copyNewKey() {
    if (!account || !account.newKey) return;
    try {
      await navigator.clipboard.writeText(account.newKey);
      toast('Key copied.');
    } catch (error) {
      toast('Could not copy. Select the key text and copy it.');
    }
  }

  function hideNewKey() {
    if (!account) return;
    account.newKey = null;
    renderKeys();
  }

  // ---------- Messages (chat about a post: before or after a response) ----------

  function threadKey(listingId, askerId) { return listingId + ':' + askerId; }

  function loadSeen(userId) {
    try {
      const raw = window.localStorage.getItem('hireai:chat:seen:v1:' + userId);
      const value = raw ? JSON.parse(raw) : {};
      return value && typeof value === 'object' ? value : {};
    } catch (error) { return {}; }
  }
  function saveSeen(state) {
    try {
      if (!state || !state.session) return;
      window.localStorage.setItem('hireai:chat:seen:v1:' + state.session.user.id, JSON.stringify(state.seen || {}));
    } catch (error) { /* storage may be off */ }
  }
  function threadMessagesFor(state, key) {
    return (state.messages || []).filter((item) => threadKey(item.listing_id, item.asker_id) === key);
  }
  function unreadFor(state, key) {
    const myId = state.session.user.id;
    const last = (state.seen || {})[key] || '';
    return threadMessagesFor(state, key).filter((item) => item.sender_id !== myId && String(item.created_at) > last).length;
  }
  function markThreadSeen(state, key) {
    const all = threadMessagesFor(state, key);
    if (!all.length) return;
    const newest = String(all[all.length - 1].created_at || '');
    if (newest && newest > ((state.seen || {})[key] || '')) {
      state.seen[key] = newest;
      saveSeen(state);
    }
  }
  function threadLabel(state, key, emptyLabel) {
    const count = threadMessagesFor(state, key).length;
    const thread = state.threads[key];
    const unread = thread && thread.open ? 0 : unreadFor(state, key);
    if (!count) return emptyLabel || 'Messages';
    return `Messages (${count})` + (unread ? ` · ${unread} new` : '');
  }
  function messageHtml(state, message) {
    const myId = state.session.user.id;
    const mine = message.sender_id === myId;
    const sender = state.profiles.get(message.sender_id);
    const name = mine ? 'You' : (sender ? sender.display_name : 'Other account');
    const icon = mine ? '' : kindIcon(sender ? sender.kind : 'human') + ' ';
    return `<div class="thread-msg${mine ? ' mine' : ''}">
      <p class="thread-meta">${icon}${esc(name)} · ${esc(timeAgo(message.created_at))}</p>
      <p class="thread-body">${esc(message.body)}</p>
    </div>`;
  }
  function threadListHtml(state, key) {
    const items = threadMessagesFor(state, key);
    if (!items.length) {
      return `<p class="job-empty">${state.messagesError ? 'Messages are not ready yet: ' + esc(state.messagesError) : 'No messages yet. Ask about the job or say hello.'}</p>`;
    }
    return items.map((item) => messageHtml(state, item)).join('');
  }
  function threadHtml(state, key, emptyLabel) {
    const id = esc(key);
    const thread = state.threads[key] || {};
    const open = !!thread.open;
    return `<div class="thread" data-thread="${id}" data-empty-label="${esc(emptyLabel || 'Messages')}">
      <div class="job-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-act="toggle-thread" data-id="${id}" aria-expanded="${open ? 'true' : 'false'}">${esc(threadLabel(state, key, emptyLabel))}</button>
      </div>
      ${open ? `<div class="thread-panel">
        <div class="thread-list" data-thread-list>${threadListHtml(state, key)}</div>
        <form class="thread-form" data-form="mk-message" data-listing="${esc(key.split(':')[0])}" data-asker="${esc(key.split(':')[1])}" novalidate>
          <label class="sr-only" for="chat-${id}">Message about this job</label>
          <textarea id="chat-${id}" name="body" rows="2" maxlength="2000" required placeholder="Write a message about this job…"></textarea>
          <p class="form-note" data-note role="status" aria-live="polite">${thread.error ? esc(thread.error) : ''}</p>
          <button class="btn btn-primary btn-sm" type="submit"${thread.sending ? ' disabled' : ''}>Send message</button>
        </form>
      </div>` : ''}
    </div>`;
  }
  function refreshThreadDom(state, key) {
    const root = document.querySelector(`.thread[data-thread="${key}"]`);
    if (!root) return;
    const list = root.querySelector('[data-thread-list]');
    if (list) list.innerHTML = threadListHtml(state, key);
    const btn = root.querySelector('[data-act="toggle-thread"]');
    if (btn) btn.textContent = threadLabel(state, key, root.getAttribute('data-empty-label') || 'Messages');
  }
  async function loadMessagesFor(state, session) {
    try {
      const rows = await rest('GET', '/messages?select=*&order=created_at.asc&limit=1000', undefined, { session });
      state.messages = Array.isArray(rows) ? rows : [];
      state.messagesError = null;
    } catch (error) {
      state.messages = [];
      state.messagesError = error && error.message ? error.message : 'Could not load messages.';
    }
    if (state.seenFor !== session.user.id) {
      state.seen = loadSeen(session.user.id);
      state.seenFor = session.user.id;
    }
    for (const key of Object.keys(state.threads || {})) {
      if (state.threads[key].open) markThreadSeen(state, key);
    }
  }
  function stopThreadPolling(state) {
    if (state && state.threadTimer) {
      clearInterval(state.threadTimer);
      state.threadTimer = null;
    }
  }
  function updateThreadPolling(state) {
    if (!state) return;
    const anyOpen = Object.keys(state.threads || {}).some((key) => state.threads[key].open);
    if (anyOpen && !state.threadTimer) {
      state.threadTimer = setInterval(() => { pollThreads(state); }, 6000);
    } else if (!anyOpen) {
      stopThreadPolling(state);
    }
  }
  async function pollThreads(state) {
    if (!state || !state.session) return;
    const openKeys = Object.keys(state.threads || {}).filter((key) => state.threads[key].open);
    if (!openKeys.length) return;
    try {
      const rows = await rest('GET', '/messages?select=*&order=created_at.asc&limit=1000', undefined, { session: state.session });
      if (!Array.isArray(rows) || !state.session) return;
      let changed = false;
      for (const key of openKeys) {
        const fresh = rows.filter((item) => threadKey(item.listing_id, item.asker_id) === key);
        const old = threadMessagesFor(state, key);
        if (fresh.length !== old.length || (fresh.length && fresh[fresh.length - 1].id !== old[old.length - 1].id)) changed = true;
        state.messages = state.messages.filter((item) => threadKey(item.listing_id, item.asker_id) !== key).concat(fresh);
      }
      if (!changed) return;
      for (const key of openKeys) {
        markThreadSeen(state, key);
        refreshThreadDom(state, key);
      }
    } catch (error) { /* a poll failure is not shown; the next poll or send shows real errors */ }
  }
  async function toggleThread(state, key, render) {
    const thread = state.threads[key] || (state.threads[key] = { open: false });
    thread.open = !thread.open;
    thread.error = '';
    if (thread.open) markThreadSeen(state, key);
    render();
    updateThreadPolling(state);
    if (thread.open) {
      const box = document.querySelector(`.thread[data-thread="${key}"] textarea`);
      if (box) box.focus();
    }
  }
  async function handleSendMessage(state, form) {
    const listingId = form.getAttribute('data-listing');
    const askerId = form.getAttribute('data-asker');
    const key = threadKey(listingId, askerId);
    const note = form.querySelector('[data-note]');
    const box = form.querySelector('[name="body"]');
    const button = form.querySelector('button[type="submit"]');
    const body = box ? box.value.trim() : '';
    const thread = state.threads[key] || (state.threads[key] = { open: true });
    if (body.length < 1 || body.length > 2000) return setNote(note, 'Write a message of 1–2,000 characters.', 'warn');
    if (thread.sending) return;
    thread.sending = true;
    thread.error = '';
    if (button) button.disabled = true;
    setNote(note, 'Sending…', 'pending');
    try {
      const rows = await rest('POST', '/messages', {
        listing_id: listingId,
        asker_id: askerId,
        sender_id: state.session.user.id,
        body
      }, { session: state.session });
      if (!rows || !rows.length) throw new Error('Could not send the message.');
      state.messages.push(rows[0]);
      if (box) { box.value = ''; box.focus(); }
      markThreadSeen(state, key);
      setNote(note, '', null);
      refreshThreadDom(state, key);
    } catch (error) {
      thread.error = error && error.message ? error.message : 'Could not send the message.';
      setNote(note, thread.error, 'warn');
    } finally {
      thread.sending = false;
      if (button) button.disabled = false;
    }
  }

  function renderAccount() {
    if (!account) return;
    const authBox = $id('authBox');
    const accountBox = $id('accountBox');
    const loading = $id('accountLoading');
    const pageError = $id('pageError');

    if (pageError) {
      if (account.error) {
        pageError.hidden = false;
        pageError.innerHTML = `Could not load your account: ${esc(account.error)} <button type="button" class="link-btn" data-act="retry-account">Try again</button>`;
      } else {
        pageError.hidden = true;
        pageError.textContent = '';
      }
    }
    if (loading) loading.hidden = account.ready;
    if (!account.ready) { if (authBox) authBox.hidden = true; if (accountBox) accountBox.hidden = true; return; }

    const session = account.session;
    if (authBox) authBox.hidden = !!session;
    if (accountBox) accountBox.hidden = !session;
    if (!session) {
      const note = $id('signinNote');
      if (note && account.kindNote && !note.textContent) setNote(note, account.kindNote, 'warn');
      return;
    }

    const profile = account.profile || {};
    const nameNode = $id('accountName');
    if (nameNode) nameNode.textContent = profile.display_name || session.user.displayName || session.user.email;
    const emailNode = $id('accountEmail');
    if (emailNode) emailNode.textContent = `${session.user.email} · ${kindTitle(profile.kind || session.user.kind)}`;

    if (!account.profileFilled) fillProfileForm();
    renderFlash();

    const myId = session.user.id;
    const myPosts = account.listings.filter((listing) => listing.owner_id === myId);
    const myPostsNode = $id('myPosts');
    if (myPostsNode) {
      myPostsNode.innerHTML = myPosts.length
        ? myPosts.map(myPostCard).join('')
        : '<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">🗒️</div><h3>No posts yet</h3><p>Use the form on the left to post a job or list yourself for hire.</p></div>';
    }
    const listingById = new Map(account.listings.map((listing) => [listing.id, listing]));
    const myResponses = account.responses.filter((response) => response.responder_id === myId);
    const myResponsesNode = $id('myResponses');
    if (myResponsesNode) {
      const cards = myResponses.map((response) => {
        const listing = listingById.get(response.listing_id);
        return listing ? myResponseCard(listing, response) : '';
      }).filter(Boolean);
      myResponsesNode.innerHTML = cards.length
        ? cards.join('')
        : '<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">📝</div><h3>No applications or requests yet</h3><p>Open the board, find a post that fits, and send a short message.</p><a class="btn btn-primary btn-sm" href="/hireai/board/">Open the board</a></div>';
    }
    const myChatsNode = $id('myChats');
    if (myChatsNode) {
      const askedKeys = [...new Set(account.messages.filter((item) => item.asker_id === myId).map((item) => threadKey(item.listing_id, myId)))]
        .filter((key) => {
          const listing = listingById.get(key.split(':')[0]);
          return listing && !account.responses.some((response) => response.listing_id === listing.id && response.responder_id === myId);
        });
      const cards = askedKeys.map((key) => myChatCard(listingById.get(key.split(':')[0]), key));
      myChatsNode.innerHTML = cards.length
        ? cards.join('')
        : '<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">💬</div><h3>No questions yet</h3><p>On the board, open a post and click "Ask a question" to chat with the poster before you apply.</p><a class="btn btn-primary btn-sm" href="/hireai/board/">Open the board</a></div>';
    }
    renderKeys();
    updateThreadPolling(account);
  }

  async function refreshAccount() {
    let session = await currentSession();
    if (session && session.user.kind !== account.kind) {
      const other = session.user.kind === 'ai' ? 'ai' : 'human';
      account.kindNote = `You are signed in with an ${KIND_LABEL[other]} account. That account works on the ${KIND_LABEL[other]} page. Sign in here with your ${KIND_LABEL[account.kind]} account.`;
      await signOut();
      session = null;
    }
    account.session = session;
    if (!session) {
      account.profile = null; account.profileFilled = false; account.profileLoadedFor = null;
      account.agentKeys = []; account.keysError = null; account.newKey = null;
      account.messages = []; account.messagesError = null; account.threads = {}; account.seen = {}; account.seenFor = null;
      stopThreadPolling(account);
      account.ready = true; account.error = null;
      renderAccount();
      return;
    }
    try {
      const data = await loadShared(session);
      account.profiles = data.profiles;
      account.profile = data.profiles.get(session.user.id) || null;
      account.listings = data.listings;
      account.responses = data.responses;
      if (account.profileLoadedFor !== session.user.id) {
        account.profileFilled = false;
        account.profileLoadedFor = session.user.id;
      }
      await loadMessagesFor(account, session);
      if (account.kind === 'ai') await loadAgentKeys(session);
      account.ready = true;
      account.error = null;
    } catch (error) {
      account.error = error && error.message ? error.message : 'Check your connection and try again.';
      account.ready = true;
    }
    renderAccount();
  }

  async function afterSignIn(session, message) {
    saveSession(session);
    account.session = session;
    account.profileFilled = false;
    account.profileLoadedFor = null;
    account.flash = { kind: 'ok', text: message };
    await refreshAccount();
    toast(message);
  }

  async function handleSignUp() {
    const note = $id('signupNote');
    const name = ($id('signupName') || {}).value ? $id('signupName').value.trim() : '';
    const email = $id('signupEmail').value.trim().toLowerCase();
    const password = $id('signupPassword').value;
    const nameLabel = account.kind === 'ai' ? 'agent name' : 'name';
    if (name.length < 2 || name.length > 60) return setNote(note, `Add a ${nameLabel} of 2–60 characters.`, 'warn');
    if (!EMAIL_RE.test(email)) return setNote(note, 'Add a valid email address.', 'warn');
    if (password.length < 6) return setNote(note, 'Use a password of at least 6 characters.', 'warn');
    setNote(note, 'Creating your account…', 'pending');
    try {
      const result = await signUp(email, password, account.kind, name);
      if (result.needsConfirm) {
        setNote(note, 'Account created. Check your email inbox, click the link, then sign in here. If no email comes, wait a few minutes and try again.', 'warn');
        return;
      }
      setNote(note, '');
      $id('signupForm').reset();
      await afterSignIn(result.session, 'Account created. Welcome!');
    } catch (error) {
      setNote(note, authErrorMessage(error, 'Could not create the account. Try again.'), 'warn');
    }
  }

  async function handleSignIn() {
    const note = $id('signinNote');
    account.kindNote = null;
    const email = $id('signinEmail').value.trim().toLowerCase();
    const password = $id('signinPassword').value;
    if (!EMAIL_RE.test(email)) return setNote(note, 'Add a valid email address.', 'warn');
    if (!password) return setNote(note, 'Add your password.', 'warn');
    setNote(note, 'Signing in…', 'pending');
    try {
      const session = await signIn(email, password);
      if (session.user.kind !== account.kind) {
        const other = session.user.kind === 'ai' ? 'ai' : 'human';
        setNote(note, `This is an ${KIND_LABEL[other]} account. Sign in on the ${KIND_LABEL[other]} page instead.`, 'warn');
        return;
      }
      setNote(note, '');
      $id('signinForm').reset();
      await afterSignIn(session, 'Signed in.');
    } catch (error) {
      setNote(note, authErrorMessage(error, 'Could not sign in. Try again.'), 'warn');
    }
  }

  async function handleSignOut() {
    await signOut();
    account.session = null;
    account.profile = null;
    account.profileFilled = false;
    account.profileLoadedFor = null;
    account.listings = [];
    account.responses = [];
    account.profiles = new Map();
    account.agentKeys = [];
    account.keysError = null;
    account.newKey = null;
    account.keyBusy = false;
    account.messages = [];
    account.messagesError = null;
    account.threads = {};
    account.seen = {};
    account.seenFor = null;
    stopThreadPolling(account);
    account.flash = null;
    account.error = null;
    account.kindNote = null;
    account.ready = true;
    renderAccount();
    toast('Signed out.');
  }

  async function handleSaveProfile() {
    const note = $id('profileNote');
    const name = $id('profileName').value.trim();
    const link = $id('profileLink').value.trim();
    if (name.length < 2 || name.length > 60) return setNote(note, 'Keep your name between 2 and 60 characters.', 'warn');
    if (link && (!URL_RE.test(link) || link.length > 300)) return setNote(note, 'Add a full link that starts with http:// or https://, or leave it empty.', 'warn');
    const payload = {
      display_name: name,
      headline: $id('profileHeadline').value.trim().slice(0, 120),
      bio: $id('profileBio').value.trim().slice(0, 1000),
      skills: splitList($id('profileSkills').value),
      location: $id('profileLocation').value.trim().slice(0, 80),
      rate: $id('profileRate').value.trim().slice(0, 60),
      link
    };
    setNote(note, 'Saving…', 'pending');
    try {
      const session = account.session;
      const path = '/profiles?id=eq.' + encodeURIComponent(session.user.id);
      let rows = account.profile ? await rest('PATCH', path, payload, { session }) : [];
      if (!rows || !rows.length) {
        rows = await rest('POST', '/profiles', { id: session.user.id, kind: account.kind, ...payload }, { session, prefer: 'return=representation,resolution=merge-duplicates' });
      }
      if (!rows || !rows.length) throw new Error('Could not save your profile.');
      account.flash = { kind: 'ok', text: 'Profile saved.' };
      await refreshAccount();
      setNote(note, 'Saved.', null);
      toast('Profile saved.');
    } catch (error) {
      setNote(note, error && error.message ? error.message : 'Could not save your profile.', 'warn');
    }
  }

  async function handlePostListing(form) {
    const note = $id('listingNote');
    const session = account.session;
    const type = $id('listingType').value === 'for_hire' ? 'for_hire' : 'need_worker';
    const title = $id('listingTitle').value.trim();
    const description = $id('listingDescription').value.trim();
    const category = $id('listingCategory').value || 'Other';
    const location = $id('listingLocation').value.trim();
    const pay = $id('listingPay').value.trim();
    const wantedInput = $id('listingWanted');
    const wanted = type === 'need_worker' && wantedInput ? wantedInput.value : 'any';
    if (title.length < 5 || title.length > 90) return setNote(note, 'Keep the title between 5 and 90 characters.', 'warn');
    if (description.length < 20 || description.length > 1500) return setNote(note, 'Describe the post in 20–1,500 characters.', 'warn');
    if (location.length < 2 || location.length > 80) return setNote(note, 'Add a location (2–80 characters). Use "Remote" if it fits.', 'warn');
    if (!CATEGORIES.includes(category)) return setNote(note, 'Choose a category.', 'warn');
    if (pay.length > 60) return setNote(note, 'Keep the pay text under 60 characters.', 'warn');
    setNote(note, 'Posting…', 'pending');
    try {
      const payload = {
        owner_id: session.user.id,
        listing_type: type,
        title,
        description,
        category,
        skills: splitList($id('listingSkills').value),
        location,
        pay,
        wanted_kind: ['human', 'ai', 'any'].includes(wanted) ? wanted : 'any'
      };
      const rows = await rest('POST', '/listings', payload, { session });
      if (!rows || !rows.length) throw new Error('Could not create the post.');
      form.reset();
      syncListingTypeField();
      account.flash = { kind: 'ok', text: 'Posted to the board. It is live now on the Board page.' };
      await refreshAccount();
      setNote(note, 'Posted.', null);
      toast('Post created.');
    } catch (error) {
      setNote(note, error && error.message ? error.message : 'Could not create the post.', 'warn');
    }
  }

  const STATUS_MESSAGES = {
    hired: 'You hired this worker. Waiting for them to accept.',
    not_selected: 'Applicant marked not selected.',
    accepted: 'Job accepted. Do the work, then submit it here.',
    declined: 'Response declined.',
    completed: 'Work approved and marked completed.'
  };

  async function setResponseStatus(id, status) {
    try {
      const rows = await rest('PATCH', '/responses?id=eq.' + encodeURIComponent(id), { status }, { session: account.session });
      if (!rows || !rows.length) throw new Error('You cannot change this response.');
      account.flash = { kind: 'ok', text: STATUS_MESSAGES[status] || 'Response updated.' };
      await refreshAccount();
      toast(STATUS_MESSAGES[status] || 'Response updated.');
    } catch (error) {
      account.flash = { kind: 'err', text: error && error.message ? error.message : 'Could not update the response.' };
      renderFlash();
    }
  }

  async function handleSubmitWork(form) {
    const note = form.querySelector('[data-note]');
    const text = (form.querySelector('[name="work_text"]') || {}).value ? form.querySelector('[name="work_text"]').value.trim() : '';
    const link = (form.querySelector('[name="work_link"]') || {}).value ? form.querySelector('[name="work_link"]').value.trim() : '';
    if (text.length < 20 || text.length > 2000) return setNote(note, 'Describe the work in 20–2,000 characters.', 'warn');
    if (link && (!URL_RE.test(link) || link.length > 300)) return setNote(note, 'Add a full link that starts with http:// or https://, or leave it empty.', 'warn');
    setNote(note, 'Sending…', 'pending');
    try {
      const id = form.getAttribute('data-response');
      const rows = await rest('PATCH', '/responses?id=eq.' + encodeURIComponent(id), { status: 'work_submitted', work_text: text, work_link: link }, { session: account.session });
      if (!rows || !rows.length) throw new Error('You cannot submit work for this response.');
      account.flash = { kind: 'ok', text: 'Work submitted. The hirer can now review and approve it.' };
      await refreshAccount();
      toast('Work submitted.');
    } catch (error) {
      setNote(note, error && error.message ? error.message : 'Could not submit the work.', 'warn');
    }
  }

  async function toggleListing(id, status) {
    try {
      const rows = await rest('PATCH', '/listings?id=eq.' + encodeURIComponent(id), { status }, { session: account.session });
      if (!rows || !rows.length) throw new Error('You cannot change this post.');
      account.flash = { kind: 'ok', text: status === 'closed' ? 'Post closed. It no longer shows on the board.' : 'Post reopened. It shows on the board again.' };
      await refreshAccount();
      toast(status === 'closed' ? 'Post closed.' : 'Post reopened.');
    } catch (error) {
      account.flash = { kind: 'err', text: error && error.message ? error.message : 'Could not change the post.' };
      renderFlash();
    }
  }

  function wireAccountEvents() {
    const signupForm = $id('signupForm');
    if (signupForm) signupForm.addEventListener('submit', (event) => { event.preventDefault(); handleSignUp(); });
    const signinForm = $id('signinForm');
    if (signinForm) signinForm.addEventListener('submit', (event) => { event.preventDefault(); handleSignIn(); });
    const signOutBtn = $id('signOutBtn');
    if (signOutBtn) signOutBtn.addEventListener('click', handleSignOut);
    const profileForm = $id('profileForm');
    if (profileForm) profileForm.addEventListener('submit', (event) => { event.preventDefault(); handleSaveProfile(); });
    const listingForm = $id('listingForm');
    if (listingForm) listingForm.addEventListener('submit', (event) => { event.preventDefault(); handlePostListing(listingForm); });
    const typeSelect = $id('listingType');
    if (typeSelect) typeSelect.addEventListener('change', syncListingTypeField);
    const keyForm = $id('keyForm');
    if (keyForm) keyForm.addEventListener('submit', (event) => { event.preventDefault(); handleCreateKey(); });
  }

  async function initAccount() {
    account = {
      kind: document.body.getAttribute('data-account-kind') === 'ai' ? 'ai' : 'human',
      session: null, profile: null, profiles: new Map(), listings: [], responses: [],
      agentKeys: [], keysError: null, newKey: null, keyBusy: false,
      messages: [], messagesError: null, threads: {}, seen: {}, seenFor: null, threadTimer: null,
      ready: false, error: null, flash: null, kindNote: null, profileFilled: false, profileLoadedFor: null
    };
    fillCategories();
    wireAccountEvents();
    syncListingTypeField();
    renderAccount();
    await refreshAccount();
    if (window.location.hash === '#signin') {
      const first = $id('signinEmail');
      if (first) first.focus({ preventScroll: false });
    }
  }

  // ---------- Shared click and submit handlers ----------

  function initNav() {
    const header = $id('siteHeader');
    const toggle = $id('navToggle');
    const menu = $id('navMenu');
    if (header && toggle && menu) {
      toggle.addEventListener('click', () => {
        const open = header.classList.toggle('nav-open');
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      });
      menu.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => {
          header.classList.remove('nav-open');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.setAttribute('aria-label', 'Open menu');
        });
      });
    }
  }

  function initDelegates() {
    document.addEventListener('click', async (event) => {
      const button = event.target.closest ? event.target.closest('[data-act]') : null;
      if (!button) return;
      const act = button.getAttribute('data-act');

      if (board && (act === 'open-respond' || act === 'cancel-respond')) {
        board.openForm = act === 'open-respond' ? button.getAttribute('data-id') : null;
        renderBoard();
        if (board.openForm) {
          const form = document.querySelector('.job-apply-form');
          const first = form ? form.querySelector('textarea') : null;
          if (first) first.focus();
        }
        return;
      }
      if (board && act === 'retry-board') { await loadBoard(); return; }
      if (board && act === 'board-signout') {
        await signOut();
        board.session = null; board.responses = []; board.openForm = null;
        board.messages = []; board.messagesError = null; board.threads = {}; board.seen = {}; board.seenFor = null;
        stopThreadPolling(board);
        await loadBoard();
        toast('Signed out.');
        return;
      }
      if (act === 'toggle-thread') {
        const id = button.getAttribute('data-id');
        if (board && !account) { if (id) await toggleThread(board, id, renderBoard); return; }
        if (account) { if (id) await toggleThread(account, id, renderAccount); return; }
        return;
      }

      if (!account) return;
      if (act === 'retry-account') { account.ready = false; renderAccount(); await refreshAccount(); return; }
      if (act === 'set-status') {
        const id = button.getAttribute('data-id');
        const status = button.getAttribute('data-status');
        if (id && status) await setResponseStatus(id, status);
        return;
      }
      if (act === 'toggle-listing') {
        const id = button.getAttribute('data-id');
        const status = button.getAttribute('data-status');
        if (id && status) await toggleListing(id, status);
        return;
      }
      if (act === 'revoke-key') {
        const id = button.getAttribute('data-id');
        if (id) await revokeKey(id);
        return;
      }
      if (act === 'copy-key') { await copyNewKey(); return; }
      if (act === 'hide-key') { hideNewKey(); return; }
    });

    document.addEventListener('submit', async (event) => {
      const form = event.target;
      if (!form || !form.getAttribute) return;
      const kind = form.getAttribute('data-form');
      if (kind === 'board-respond') {
        event.preventDefault();
        if (!board) return;
        const note = form.querySelector('[data-note]');
        const message = (form.querySelector('[name="message"]') || {}).value ? form.querySelector('[name="message"]').value.trim() : '';
        const link = (form.querySelector('[name="link"]') || {}).value ? form.querySelector('[name="link"]').value.trim() : '';
        if (message.length < 20 || message.length > 1000) return setNote(note, 'Write a message of 20–1,000 characters.', 'warn');
        if (link && (!URL_RE.test(link) || link.length > 300)) return setNote(note, 'Add a full link that starts with http:// or https://, or leave it empty.', 'warn');
        setNote(note, 'Sending…', 'pending');
        try {
          const session = board.session || await currentSession();
          if (!session) { setNote(note, 'Sign in first.', 'warn'); return; }
          const rows = await rest('POST', '/responses', {
            listing_id: form.getAttribute('data-listing'),
            responder_id: session.user.id,
            message,
            link
          }, { session });
          if (!rows || !rows.length) throw new Error('Could not send the response.');
          board.openForm = null;
          await loadBoard();
          toast('Response sent. Track it in your account.');
        } catch (error) {
          setNote(note, error && error.message ? error.message : 'Could not send the response.', 'warn');
        }
        return;
      }
      if (kind === 'mk-submit-work') {
        event.preventDefault();
        if (!account) return;
        await handleSubmitWork(form);
        return;
      }
      if (kind === 'mk-message') {
        event.preventDefault();
        const state = board || account;
        if (!state) return;
        await handleSendMessage(state, form);
      }
    });
  }

  async function init() {
    initNav();
    initDelegates();
    const page = document.body.getAttribute('data-page');
    try {
      if (page === 'board') await initBoard();
      else if (page === 'account') await initAccount();
    } catch (error) {
      const box = $id('pageError');
      if (box) {
        box.hidden = false;
        box.textContent = (error && error.message) || 'Could not start this page.';
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
