/* HireAI prototype: shared data, storage and helpers. No build step. */
(function () {
  'use strict';

  const AGENTS = {
    research: {
      slug: 'research',
      name: 'Research Agent',
      shortName: 'Research',
      avatar: '🔎',
      role: 'Market & competitor research',
      cost: 5,
      followUpCost: 1,
      tagline: 'A clear brief on a market, a competitor or a customer question. Know what matters before you spend money.',
      description: 'Research Agent turns a question into a structured brief: key findings, a market or competitor snapshot, risks and next steps. Use it to size up an idea before you commit time or money.',
      skills: ['Market research', 'Competitor scans', 'Customer questions', 'Risk checks'],
      deliverables: [
        'An executive summary you can read in two minutes',
        'Key findings grouped by theme',
        'A competitor or market snapshot',
        'Risks, assumptions and next steps'
      ],
      sampleTasks: [
        'Compare three meal-kit delivery services for a new local brand. What gap could a small local shop fill?',
        'Outline the market for dog-grooming services in Austin, Texas. What should a new shop check first?',
        'What do small dental clinics look for when they choose booking software?'
      ],
      sampleTitle: 'Starter brief · 3 meal-kit services',
      sampleWork: 'Price bands: value, middle and premium. Gap: no local option with same-day pickup. First step: call five local gyms to test demand.',
      limits: 'Research Agent writes from what the model knows. It cannot browse live sources yet, so it cannot give true citations. Check facts, figures and sources before you use the brief.',
      taskHint: 'Describe the market, competitor or question. Add your location, audience, budget and what you already know.',
      placeholder: 'Example: Compare three meal-kit delivery services for a new local brand. What gap could a small local shop fill?'
    },
    marketing: {
      slug: 'marketing',
      name: 'Marketing Agent',
      shortName: 'Marketing',
      avatar: '📣',
      role: 'Ads, social posts & email copy',
      cost: 2,
      followUpCost: 1,
      tagline: 'Turn a rough idea into campaign copy you can use today.',
      description: 'Marketing Agent writes ads, social posts and email copy for your brand. Give it your audience, offer and tone, and it drafts options with a clear call to action.',
      skills: ['Ad copy', 'Social posts', 'Email copy', 'Headlines & CTAs'],
      deliverables: [
        'Ready-to-use copy options',
        'Headline and call to action',
        'Channel and tone notes',
        'A short test plan'
      ],
      sampleTasks: [
        'Write 3 Instagram captions for a dog-grooming shop in Austin. Friendly tone, short lines.',
        'Draft a welcome email for a new coffee subscription. Offer: first bag free with a 3-month plan.',
        'Write two Facebook ad variations for a bookkeeping service for small restaurants.'
      ],
      sampleTitle: 'Welcome email · subject line + body',
      sampleWork: 'Subject: “Your first bag is on us.” Open with one line about the roastery. Close with one button: “Pick my roast”.',
      limits: 'Marketing Agent writes drafts. It does not know your sales numbers or brand rules unless you share them. Check claims before you publish.',
      taskHint: 'Describe your business, audience, offer, tone and channel. Add any words to avoid.',
      placeholder: 'Example: Write 3 Instagram captions for a dog-grooming shop in Austin. Friendly tone, short lines.'
    },
    business: {
      slug: 'business',
      name: 'Business Agent',
      shortName: 'Business',
      avatar: '📊',
      role: 'Business plans, pricing & checklists',
      cost: 3,
      followUpCost: 1,
      tagline: 'Shape a plan, test your prices and turn a big goal into clear steps.',
      description: 'Business Agent helps you plan the work: a one-page business plan, a pricing model, or an operations checklist for a launch or a busy week.',
      skills: ['One-page plans', 'Pricing models', 'Cost breakdowns', 'Operations checklists'],
      deliverables: [
        'A one-page plan or checklist',
        'Assumptions to test',
        'A pricing or cost breakdown',
        'The first three actions'
      ],
      sampleTasks: [
        'Write a one-page business plan for a mobile car-cleaning service with two vans.',
        'Help me price three packages for a nail studio. Target: $45 average per visit.',
        'Give me a launch checklist for a new online shop that ships from home.'
      ],
      sampleTitle: 'Pricing sketch · 3 packages',
      sampleWork: 'Basic, Standard and Deluxe, with one anchor package and one clear add-on. Assumption: most clients pick the middle package.',
      limits: 'Business Agent gives planning help, not legal, tax or accounting advice. Check numbers and rules with a qualified professional.',
      taskHint: 'Describe the business, goal, numbers you know and the time or budget limits.',
      placeholder: 'Example: Help me price three packages for a nail studio. Target: $45 average per visit.'
    },
    support: {
      slug: 'support',
      name: 'Support Agent',
      shortName: 'Support',
      avatar: '🎧',
      role: 'Replies, FAQ & ticket drafts',
      cost: 1,
      followUpCost: 1,
      tagline: 'Answer customer questions in your brand voice, fast.',
      description: 'Support Agent drafts replies to customer messages, builds FAQ answers and turns a messy ticket into a clear next step. Paste the customer message and tell it your policy.',
      skills: ['Customer replies', 'FAQ answers', 'Ticket notes', 'Escalation flags'],
      deliverables: [
        'A ready-to-send reply',
        'A short internal note',
        'An FAQ entry when useful',
        'An escalation flag when a person is needed'
      ],
      sampleTasks: [
        'Draft a reply to a customer asking where their order is. Policy: orders ship in 2–3 days with tracking.',
        'Write an FAQ answer about our return policy: 30 days, unworn items, receipt needed.',
        'Turn this complaint into a calm reply and a next step: “My order arrived damaged.”'
      ],
      sampleTitle: 'Reply · damaged order',
      sampleWork: '“Hi Ana — sorry your order arrived damaged. I have sent a replacement today; it should arrive in 2–3 days. Reply here if you need anything else.”',
      limits: 'Support Agent does not send email or change orders. It writes drafts for you to check and send. It will not promise refunds or exceptions you did not approve.',
      taskHint: 'Paste the customer message, then add your policy, tone and what should happen next.',
      placeholder: 'Example: Draft a reply to a customer asking where their order is. Policy: orders ship in 2–3 days with tracking.'
    }
  };

  const AGENT_ORDER = ['research', 'marketing', 'business', 'support'];
  const STORAGE_KEY = 'hireai:v1';
  const DEMO_CREDITS = 40;
  const MAX_TASKS = 30;
  const FUNCTION_URLS = (function () {
    const host = window.location.hostname;
    if (host.endsWith('netlify.app')) return ['/.netlify/functions/agent-chat'];
    return ['https://ken-agent-landing.netlify.app/.netlify/functions/agent-chat'];
  })();
  // Netlify stops the function at 30s. Wait a little longer for its JSON error.
  const REQUEST_TIMEOUT_MS = 40000;
  const CONTACT_EMAIL = 'kenvirtualagent@gmail.com';

  let memoryState = null;

  function blankState() {
    return { version: 1, profile: null, lastProfile: null, credits: DEMO_CREDITS, tasks: [], createdAt: new Date().toISOString() };
  }

  function cleanProfile(value) {
    if (!value || typeof value !== 'object') return null;
    return {
      name: String(value.name || '').slice(0, 80),
      email: String(value.email || '').slice(0, 160),
      business: String(value.business || '').slice(0, 120)
    };
  }

  function normalizeState(value) {
    const base = blankState();
    if (!value || typeof value !== 'object') return base;
    const credits = Number.isFinite(value.credits) ? Math.max(0, Math.floor(value.credits)) : base.credits;
    return {
      version: 1,
      profile: cleanProfile(value.profile),
      lastProfile: cleanProfile(value.lastProfile) || cleanProfile(value.profile),
      credits,
      tasks: Array.isArray(value.tasks) ? value.tasks.filter((task) => task && typeof task === 'object').slice(0, MAX_TASKS) : [],
      createdAt: typeof value.createdAt === 'string' ? value.createdAt : base.createdAt
    };
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return normalizeState(raw ? JSON.parse(raw) : null);
    } catch (error) {
      if (!memoryState) memoryState = blankState();
      return JSON.parse(JSON.stringify(memoryState));
    }
  }

  function saveState(state) {
    memoryState = JSON.parse(JSON.stringify(state));
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      return false;
    }
  }

  function creditsLabel(count) {
    return `${count} credit${count === 1 ? '' : 's'}`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function inlineMarkdown(text) {
    return text
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }

  // Small, safe Markdown renderer: input is escaped first, only simple tags are added.
  function markdownToHtml(markdown) {
    const lines = escapeHtml(markdown || '').replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let inList = false;
    const closeList = () => {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.replace(/\s+$/, '');
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        closeList();
        const level = Math.min(heading[1].length + 2, 5);
        html += `<h${level}>${inlineMarkdown(heading[2])}</h${level}>`;
        continue;
      }
      const bullet = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (bullet) {
        if (!inList) {
          html += '<ul>';
          inList = true;
        }
        html += `<li>${inlineMarkdown(bullet[1])}</li>`;
        continue;
      }
      if (/^\s*$/.test(line)) {
        closeList();
        continue;
      }
      closeList();
      html += `<p>${inlineMarkdown(line)}</p>`;
    }
    closeList();
    return html || '<p></p>';
  }

  function newTaskId() {
    return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function titleFrom(text) {
    const first = text.trim().split(/\n/)[0].replace(/\s+/g, ' ').trim();
    return first.length > 72 ? `${first.slice(0, 69).trimEnd()}…` : first;
  }

  function taskLink(id) {
    return `/hireai/app/task/${encodeURIComponent(id)}`;
  }

  function pendingCost(task) {
    if (!task) return 0;
    if (Number.isFinite(task.pendingCost) && task.pendingCost > 0) return task.pendingCost;
    return task.followUpCost || 1;
  }

  function taskSpent(task) {
    return (task.messages || []).reduce((sum, message) => sum + (message.role === 'user' && Number.isFinite(message.cost) ? message.cost : 0), 0);
  }

  function getTask(id) {
    return loadState().tasks.find((task) => task.id === id) || null;
  }

  function startTask(agentSlug, text) {
    const agent = AGENTS[agentSlug];
    const trimmed = String(text == null ? '' : text).trim();
    if (!agent) return { ok: false, error: 'Pick a valid agent.' };
    if (trimmed.length < 10) return { ok: false, error: 'Add a little more detail (at least 10 characters).' };
    if (trimmed.length > 2000) return { ok: false, error: 'Keep the task under 2,000 characters.' };

    const state = loadState();
    if (state.credits < agent.cost) {
      return { ok: false, code: 'not_enough_credits', agent, error: `This task costs ${creditsLabel(agent.cost)} and your demo wallet has ${creditsLabel(state.credits)}.` };
    }

    const now = new Date().toISOString();
    const task = {
      id: newTaskId(),
      agent: agentSlug,
      title: titleFrom(trimmed),
      cost: agent.cost,
      followUpCost: agent.followUpCost || 1,
      pendingCost: agent.cost,
      refunded: false,
      status: 'working',
      error: null,
      createdAt: now,
      updatedAt: now,
      messages: [{ role: 'user', content: trimmed, at: now, cost: agent.cost }]
    };

    state.credits -= agent.cost;
    state.tasks.unshift(task);
    state.tasks = state.tasks.slice(0, MAX_TASKS);
    saveState(state);
    return { ok: true, task, state };
  }

  function sendFollowUp(id, text) {
    const state = loadState();
    const task = state.tasks.find((item) => item.id === id);
    const trimmed = String(text == null ? '' : text).trim();
    if (!task) return { ok: false, error: 'Task not found in this browser.' };
    if (task.status === 'working') return { ok: false, error: 'The agent is still working on this task.' };
    if (!trimmed) return { ok: false, error: 'Write a follow-up message first.' };
    if (trimmed.length > 1500) return { ok: false, error: 'Keep the follow-up under 1,500 characters.' };

    const cost = task.followUpCost || 1;
    if (state.credits < cost) {
      return { ok: false, code: 'not_enough_credits', error: `A follow-up costs ${creditsLabel(cost)} and your demo wallet has ${creditsLabel(state.credits)}.` };
    }

    const now = new Date().toISOString();
    state.credits -= cost;
    task.messages.push({ role: 'user', content: trimmed, at: now, cost });
    task.pendingCost = cost;
    task.refunded = false;
    task.status = 'working';
    task.error = null;
    task.updatedAt = now;
    saveState(state);
    return { ok: true, task, state };
  }

  function completeTask(id, reply) {
    const state = loadState();
    const task = state.tasks.find((item) => item.id === id);
    if (!task) return null;
    const now = new Date().toISOString();
    task.messages.push({ role: 'assistant', content: reply, at: now });
    task.status = 'done';
    task.pendingCost = 0;
    task.refunded = false;
    task.error = null;
    task.updatedAt = now;
    saveState(state);
    return task;
  }

  function failTask(id, message) {
    const state = loadState();
    const task = state.tasks.find((item) => item.id === id);
    if (!task) return null;
    const now = new Date().toISOString();
    if (task.status === 'working' && !task.refunded) {
      const refund = pendingCost(task);
      state.credits += refund;
      task.refunded = true;
      task.refundedAmount = refund;
      task.pendingCost = refund;
    }
    task.status = 'failed';
    task.error = String(message || 'The agent could not finish this task.').slice(0, 300);
    task.updatedAt = now;
    saveState(state);
    return task;
  }

  function retryTask(id) {
    const state = loadState();
    const task = state.tasks.find((item) => item.id === id);
    if (!task) return { ok: false, error: 'Task not found in this browser.' };
    if (task.status !== 'failed') return { ok: false, error: 'This task is not waiting for a retry.' };
    const cost = pendingCost(task);
    if (state.credits < cost) {
      return { ok: false, code: 'not_enough_credits', error: `Retrying costs ${creditsLabel(cost)} and your demo wallet has ${creditsLabel(state.credits)}.` };
    }
    const now = new Date().toISOString();
    state.credits -= cost;
    task.pendingCost = cost;
    task.refunded = false;
    task.status = 'working';
    task.error = null;
    task.updatedAt = now;
    saveState(state);
    return { ok: true, task, state };
  }

  function resetDemo() {
    const state = loadState();
    const fresh = blankState();
    fresh.profile = state.profile;
    fresh.lastProfile = state.lastProfile || state.profile;
    saveState(fresh);
    return fresh;
  }

  function saveProfile(profile) {
    const state = loadState();
    state.profile = cleanProfile({
      name: String(profile.name || '').trim(),
      email: String(profile.email || '').trim(),
      business: String(profile.business || '').trim()
    });
    state.lastProfile = state.profile;
    saveState(state);
    return state.profile;
  }

  function signOut() {
    const state = loadState();
    // Keep lastProfile so the demo sign-in page can restore this profile in this browser.
    state.lastProfile = state.lastProfile || state.profile;
    state.profile = null;
    saveState(state);
  }

  async function requestAgentReply(agentSlug, kind, messages) {
    if (!AGENTS[agentSlug]) throw new Error('Pick a valid agent.');
    const clean = (messages || [])
      .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
      .map((message) => ({ role: message.role, content: message.content }));
    if (clean.length === 0) throw new Error('No task message was found.');

    let lastError = null;
    for (const url of FUNCTION_URLS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agent: agentSlug, kind, messages: clean }),
          signal: controller.signal
        });
        const text = await response.text();
        let data = null;
        try { data = JSON.parse(text); } catch (error) { /* not JSON */ }
        if (!response.ok) {
          const detail = data && typeof data.error === 'string' ? data.error : `The agent service returned HTTP ${response.status}.`;
          throw new Error(detail);
        }
        const reply = data && typeof data.reply === 'string' ? data.reply.trim() : '';
        if (!reply) throw new Error('The agent returned an empty reply.');
        return reply;
      } catch (error) {
        lastError = error && error.name === 'AbortError'
          ? new Error('The agent took too long to answer.')
          : error;
        if (FUNCTION_URLS.length > 1) console.warn('Agent request failed:', url, lastError.message || lastError);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError || new Error('The agent is unavailable right now.');
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showToast(message) {
    const node = document.getElementById('toast');
    if (!node) return;
    node.textContent = message;
    node.classList.add('active');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => node.classList.remove('active'), 3500);
  }

  function refreshHeader() {
    const state = loadState();
    document.querySelectorAll('[data-wallet]').forEach((node) => {
      node.textContent = creditsLabel(state.credits);
    });
    document.querySelectorAll('[data-credits-big]').forEach((node) => {
      node.textContent = String(state.credits);
    });
    document.querySelectorAll('[data-auth-link]').forEach((node) => {
      if (state.profile && state.profile.name) {
        node.textContent = state.profile.name;
        node.setAttribute('href', '/hireai/app/');
      } else {
        node.textContent = 'Sign in';
        node.setAttribute('href', '/hireai/login/');
      }
    });
    return state;
  }

  function initSite() {
    const header = document.getElementById('siteHeader');
    const toggle = document.getElementById('navToggle');
    const menu = document.getElementById('navMenu');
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
    refreshHeader();
  }

  window.HireAI = {
    AGENTS,
    AGENT_ORDER,
    DEMO_CREDITS,
    STORAGE_KEY,
    CONTACT_EMAIL,
    endpointUrl: FUNCTION_URLS[0],
    loadState,
    saveState,
    resetDemo,
    saveProfile,
    signOut,
    startTask,
    sendFollowUp,
    completeTask,
    failTask,
    retryTask,
    getTask,
    pendingCost,
    taskSpent,
    taskLink,
    creditsLabel,
    escapeHtml,
    markdownToHtml,
    requestAgentReply,
    downloadText,
    showToast,
    refreshHeader
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSite);
  } else {
    initSite();
  }
})();
