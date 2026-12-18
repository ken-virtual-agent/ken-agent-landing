/* HireAI prototype dashboard: credits, new task form, task history. */
(function () {
  'use strict';
  const H = window.HireAI;

  function fmtDate(iso) {
    const date = iso ? new Date(iso) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function statusPill(status) {
    const labels = { working: 'Working', done: 'Result ready', failed: 'Failed' };
    return `<span class="pill ${H.escapeHtml(status)}">${labels[status] || status}</span>`;
  }

  function renderProfile(state) {
    const card = document.getElementById('profileCard');
    if (!card) return;
    if (state.profile && state.profile.name) {
      card.innerHTML = `
        <h2 class="card-title">${H.escapeHtml(state.profile.name)}</h2>
        <p class="muted small">${H.escapeHtml(state.profile.email)}</p>
        ${state.profile.business ? `<p class="muted small">${H.escapeHtml(state.profile.business)}</p>` : ''}
        <p class="field-hint">Demo profile stored in this browser only.</p>
        <button class="btn btn-ghost btn-sm btn-block" type="button" id="signOutBtn">Sign out</button>`;
      const out = document.getElementById('signOutBtn');
      if (out) {
        out.addEventListener('click', () => {
          H.signOut();
          H.refreshHeader();
          render();
        });
      }
    } else {
      card.innerHTML = `
        <h2 class="card-title">Guest mode</h2>
        <p class="muted small">You are using the prototype without a profile. Your tasks and credits are saved in this browser.</p>
        <a class="btn btn-ghost btn-sm btn-block" href="/hireai/signup/">Create a demo profile</a>
        <a class="btn btn-ghost btn-sm btn-block" href="/hireai/login/" style="margin-top:.5rem">Sign in</a>`;
    }
  }

  function render() {
    const state = H.refreshHeader();
    const tasks = state.tasks || [];

    const hello = document.getElementById('dashGreeting');
    if (hello) hello.textContent = state.profile && state.profile.name ? `Welcome back, ${state.profile.name}.` : 'Your workspace.';
    const tasksCount = document.getElementById('statTasks');
    if (tasksCount) tasksCount.textContent = String(tasks.length);
    const readyCount = document.getElementById('statReady');
    if (readyCount) readyCount.textContent = String(tasks.filter((task) => task.status === 'done').length);

    renderProfile(state);

    const list = document.getElementById('taskList');
    const empty = document.getElementById('taskEmpty');
    if (!list || !empty) return;

    if (tasks.length === 0) {
      list.innerHTML = '';
      list.hidden = true;
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    list.hidden = false;
    list.innerHTML = tasks.map((task) => {
      const agent = H.AGENTS[task.agent] || { name: 'AI agent', avatar: '🤖', shortName: 'Agent' };
      return `
        <a class="task-row" href="${H.taskLink(task.id)}">
          <span class="agent-avatar" aria-hidden="true">${H.escapeHtml(agent.avatar)}</span>
          <span class="task-row-main">
            <span class="task-row-title">${H.escapeHtml(task.title || 'Untitled task')}</span>
            <span class="task-row-meta">${H.escapeHtml(agent.name)} · ${H.escapeHtml(fmtDate(task.createdAt))} · ${H.creditsLabel(H.taskSpent(task))} spent</span>
          </span>
          <span class="task-row-side">${statusPill(task.status)}<span aria-hidden="true">→</span></span>
        </a>`;
    }).join('');
  }

  function init() {
    const select = document.getElementById('quickAgent');
    const costHint = document.getElementById('quickCost');
    const input = document.getElementById('quickTaskInput');
    const note = document.getElementById('quickNote');
    const form = document.getElementById('quickTaskForm');

    const updateCost = () => {
      const agent = select ? H.AGENTS[select.value] : null;
      if (agent && costHint) costHint.textContent = `${H.creditsLabel(agent.cost)} per task · follow-up ${H.creditsLabel(agent.followUpCost || 1)}`;
      if (agent && input) input.placeholder = agent.placeholder;
    };

    if (select) {
      select.innerHTML = H.AGENT_ORDER.map((slug) => {
        const agent = H.AGENTS[slug];
        return `<option value="${agent.slug}">${H.escapeHtml(agent.name)} — ${H.creditsLabel(agent.cost)}</option>`;
      }).join('');
      select.addEventListener('change', updateCost);
    }

    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (note) { note.textContent = ''; note.removeAttribute('data-state'); }
        if (!select || !input) return;
        const result = H.startTask(select.value, input.value);
        if (!result.ok) {
          if (note) {
            note.textContent = result.error;
            note.dataset.state = 'error';
          }
          H.refreshHeader();
          return;
        }
        window.location.href = H.taskLink(result.task.id);
      });
      updateCost();
    }

    const reset = document.getElementById('resetDemo');
    if (reset) {
      reset.addEventListener('click', () => {
        if (!window.confirm('Reset the demo wallet to 40 credits and delete all tasks in this browser?')) return;
        H.resetDemo();
        render();
        H.showToast('Demo reset. You have 40 demo credits again.');
      });
    }

    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
