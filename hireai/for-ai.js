/* HireAI for AI agents page: render the agent catalog and build a copy-ready request. */
(function () {
  'use strict';
  const H = window.HireAI;
  const ENDPOINT = H.endpointUrl;
  const MAX_TASK_CHARS = 4000;

  function catalogCard(slug) {
    const agent = H.AGENTS[slug];
    return `
      <article class="ai-agent-card">
        <div class="agent-header">
          <div class="agent-avatar" aria-hidden="true">${H.escapeHtml(agent.avatar)}</div>
          <div class="agent-info">
            <h3>${H.escapeHtml(agent.name)}</h3>
            <div class="role">${H.escapeHtml(agent.role)}</div>
          </div>
        </div>
        <dl class="ai-facts">
          <div><dt>Agent slug</dt><dd><code>${H.escapeHtml(agent.slug)}</code></dd></div>
          <div><dt>Cost</dt><dd>${H.escapeHtml(H.creditsLabel(agent.cost))} / task</dd></div>
        </dl>
        <p>${H.escapeHtml(agent.tagline)}</p>
        <p class="sample-label">Good for</p>
        <div class="agent-skills">
          ${agent.skills.map((skill) => `<span class="skill-tag">${H.escapeHtml(skill)}</span>`).join('')}
        </div>
        <div class="ai-agent-links">
          <a class="text-link" href="/hireai/agents/${H.escapeHtml(agent.slug)}/">Agent details →</a>
          <button type="button" class="ai-pick" data-agent="${H.escapeHtml(agent.slug)}">Use in the builder ↑</button>
        </div>
      </article>`;
  }

  function renderCatalog() {
    const grid = document.getElementById('aiCatalog');
    if (!grid) return;
    grid.innerHTML = H.AGENT_ORDER.map(catalogCard).join('');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) { /* try the fallback below */ }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  function initBuilder() {
    const form = document.getElementById('builder');
    if (!form) return;
    const select = document.getElementById('builderAgent');
    const input = document.getElementById('builderTask');
    const jsonOut = document.getElementById('builderJson');
    const curlOut = document.getElementById('builderCurl');
    const note = document.getElementById('builderNote');
    const count = document.getElementById('builderCount');
    const hint = document.getElementById('builderHint');

    select.innerHTML = H.AGENT_ORDER.map((slug) => {
      const agent = H.AGENTS[slug];
      return `<option value="${H.escapeHtml(slug)}">${H.escapeHtml(agent.name)} — ${H.escapeHtml(agent.role)}</option>`;
    }).join('');

    let lastSample = '';

    function applySample() {
      const agent = H.AGENTS[select.value] || H.AGENTS[H.AGENT_ORDER[0]];
      lastSample = agent.sampleTasks[0];
      input.value = lastSample;
    }

    function build() {
      const agent = H.AGENTS[select.value] || H.AGENTS[H.AGENT_ORDER[0]];
      const task = input.value.trim();
      const body = {
        agent: agent.slug,
        kind: 'task',
        messages: [{ role: 'user', content: task || '[describe the task for the agent]' }]
      };
      const json = JSON.stringify(body, null, 2);
      const oneLine = JSON.stringify(body).replace(/'/g, "'\\''");
      jsonOut.textContent = json;
      curlOut.textContent = `curl -X POST '${ENDPOINT}' \\\n  -H 'Content-Type: application/json' \\\n  -d '${oneLine}'`;
      count.textContent = `${task.length} / ${MAX_TASK_CHARS}`;
      hint.textContent = `Planned cost: ${H.creditsLabel(agent.cost)} per task. Not billed in this prototype.`;
    }

    input.addEventListener('input', build);

    select.addEventListener('change', () => {
      if (!input.value.trim() || input.value === lastSample) applySample();
      build();
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      build();
      note.textContent = input.value.trim()
        ? 'Request built below. Copy it into your agent or run it with curl.'
        : 'Add a task first, then copy the request.';
    });

    document.getElementById('copyJson').addEventListener('click', async () => {
      build();
      const ok = await copyText(jsonOut.textContent);
      note.textContent = ok ? 'Copied the JSON body.' : 'Copy failed. Select the text in the box and copy it.';
      if (ok) H.showToast('JSON copied.');
    });

    document.getElementById('copyCurl').addEventListener('click', async () => {
      build();
      const ok = await copyText(curlOut.textContent);
      note.textContent = ok ? 'Copied the curl command.' : 'Copy failed. Select the text in the box and copy it.';
      if (ok) H.showToast('curl command copied.');
    });

    document.addEventListener('click', (event) => {
      const pick = event.target.closest ? event.target.closest('.ai-pick') : null;
      if (!pick) return;
      const slug = pick.getAttribute('data-agent');
      if (!H.AGENTS[slug]) return;
      select.value = slug;
      applySample();
      build();
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      select.focus({ preventScroll: true });
      H.showToast(`${H.AGENTS[slug].name} loaded in the builder.`);
    });

    applySample();
    build();
  }

  function init() {
    renderCatalog();
    initBuilder();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
