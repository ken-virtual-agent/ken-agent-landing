/* HireAI agent detail page: renders the agent from shared data and starts a task. */
(function () {
  'use strict';
  const H = window.HireAI;
  const slug = document.body.getAttribute('data-agent');
  const agent = slug ? H.AGENTS[slug] : null;

  function renderAgent() {
    if (!agent) return;

    document.querySelectorAll('[data-agent-avatar]').forEach((node) => { node.textContent = agent.avatar; });
    document.querySelectorAll('[data-agent-name]').forEach((node) => { node.textContent = agent.name; });
    document.querySelectorAll('[data-agent-short]').forEach((node) => { node.textContent = agent.shortName; });
    document.querySelectorAll('[data-agent-role]').forEach((node) => { node.textContent = agent.role; });
    document.querySelectorAll('[data-agent-tagline]').forEach((node) => { node.textContent = agent.tagline; });
    document.querySelectorAll('[data-agent-cost-line]').forEach((node) => {
      node.textContent = `${H.creditsLabel(agent.cost)} per task · Follow-up: ${H.creditsLabel(agent.followUpCost || 1)}`;
    });
    document.querySelectorAll('[data-agent-skills]').forEach((node) => {
      node.innerHTML = agent.skills.map((skill) => `<span class="skill-tag">${H.escapeHtml(skill)}</span>`).join('');
    });

    const main = document.getElementById('agentMain');
    if (main) {
      main.innerHTML = `
        <section class="card">
          <h2>What this agent does</h2>
          <p>${H.escapeHtml(agent.description)}</p>
        </section>
        <section class="card">
          <h2>What you get</h2>
          <ul class="checklist">
            ${agent.deliverables.map((item) => `<li>${H.escapeHtml(item)}</li>`).join('')}
          </ul>
        </section>
        <section class="card">
          <h2>Good tasks to give it</h2>
          <p class="muted small">Pick one to fill the form, then add your own details.</p>
          <div class="chip-list">
            ${agent.sampleTasks.map((task, index) => `<button class="chip" type="button" data-sample="${index}">${H.escapeHtml(task)}</button>`).join('')}
          </div>
        </section>
        <section class="card">
          <h2>Example deliverable</h2>
          <p class="sample-label">Example, not live output</p>
          <p><strong>${H.escapeHtml(agent.sampleTitle)}</strong></p>
          <p>${H.escapeHtml(agent.sampleWork)}</p>
        </section>
        <section class="callout">
          <strong>Limits to know.</strong> ${H.escapeHtml(agent.limits)}
        </section>`;

      main.querySelectorAll('[data-sample]').forEach((button) => {
        button.addEventListener('click', () => {
          const input = document.getElementById('taskInput');
          if (!input) return;
          input.value = agent.sampleTasks[Number(button.getAttribute('data-sample'))] || '';
          updateCount();
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        });
      });
    }

    const hint = document.getElementById('taskHint');
    if (hint) hint.textContent = agent.taskHint;
    const input = document.getElementById('taskInput');
    if (input) input.placeholder = agent.placeholder;
    const button = document.getElementById('startTaskBtn');
    if (button) button.textContent = `Start task · ${H.creditsLabel(agent.cost)}`;

    const otherWrap = document.getElementById('otherAgents');
    if (otherWrap) {
      otherWrap.innerHTML = H.AGENT_ORDER.filter((item) => item !== slug).map((otherSlug) => {
        const other = H.AGENTS[otherSlug];
        return `
          <a class="other-agent" href="/hireai/agents/${other.slug}/">
            <span class="agent-avatar" aria-hidden="true">${H.escapeHtml(other.avatar)}</span>
            <span>
              <strong>${H.escapeHtml(other.name)}</strong>
              <span class="other-role">${H.escapeHtml(other.role)} · ${H.creditsLabel(other.cost)} / task</span>
            </span>
            <span aria-hidden="true">→</span>
          </a>`;
      }).join('');
    }
  }

  function updateCount() {
    const input = document.getElementById('taskInput');
    const count = document.getElementById('charCount');
    if (input && count) count.textContent = `${input.value.length} / 2000`;
  }

  function showNote(message, state) {
    const note = document.getElementById('taskNote');
    if (!note) return;
    note.textContent = message;
    if (state) note.dataset.state = state;
    else note.removeAttribute('data-state');
  }

  function init() {
    renderAgent();
    H.refreshHeader();
    if (!agent) return;

    const form = document.getElementById('taskForm');
    const input = document.getElementById('taskInput');
    if (!form || !input) return;

    input.addEventListener('input', updateCount);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      showNote('', null);
      const result = H.startTask(slug, input.value);
      if (!result.ok) {
        const suffix = result.code === 'not_enough_credits' ? ' Open Pricing to see plans, or reset the demo wallet from the dashboard.' : '';
        showNote(`${result.error}${suffix}`, 'error');
        H.refreshHeader();
        return;
      }
      const button = document.getElementById('startTaskBtn');
      if (button) {
        button.disabled = true;
        button.textContent = 'Opening your task…';
      }
      showNote('Task started. Opening the task thread…', 'pending');
      window.location.href = H.taskLink(result.task.id);
    });

    updateCount();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
