/* HireAI landing page: render agent cards and example work from shared data. */
(function () {
  'use strict';
  const H = window.HireAI;

  function agentCard(slug) {
    const agent = H.AGENTS[slug];
    return `
      <article class="agent-card${slug === 'research' ? ' featured' : ''}">
        <div class="agent-header">
          <div class="agent-avatar" aria-hidden="true">${H.escapeHtml(agent.avatar)}</div>
          <div class="agent-info">
            <h3>${H.escapeHtml(agent.name)}</h3>
            <div class="role">${H.escapeHtml(agent.role)}</div>
            <div class="status">Ready for tasks</div>
          </div>
        </div>
        <p class="agent-description">${H.escapeHtml(agent.tagline)}</p>
        <div class="agent-sample">
          <p class="sample-label">Example deliverable (not live output)</p>
          <p class="sample-text"><strong>${H.escapeHtml(agent.sampleTitle)}</strong><br>${H.escapeHtml(agent.sampleWork)}</p>
        </div>
        <div class="agent-skills">
          ${agent.skills.slice(0, 4).map((skill) => `<span class="skill-tag">${H.escapeHtml(skill)}</span>`).join('')}
        </div>
        <div class="agent-pricing">
          <div class="price">${agent.cost}<span> ${agent.cost === 1 ? 'credit' : 'credits'} / task</span></div>
          <a class="hire-button" href="/hireai/agents/${agent.slug}/">View agent →</a>
        </div>
      </article>`;
  }

  function exampleCard(slug) {
    const agent = H.AGENTS[slug];
    return `
      <article class="example-card">
        <div class="agent-header">
          <div class="agent-avatar" aria-hidden="true">${H.escapeHtml(agent.avatar)}</div>
          <div class="agent-info">
            <h3>${H.escapeHtml(agent.name)}</h3>
            <div class="role">${H.escapeHtml(agent.role)}</div>
          </div>
        </div>
        <p class="sample-label">Example: ${H.escapeHtml(agent.sampleTitle)}</p>
        <p class="example-text">${H.escapeHtml(agent.sampleWork)}</p>
        <a class="text-link" href="/hireai/agents/${agent.slug}/">Give this agent a task →</a>
      </article>`;
  }

  function render() {
    const grid = document.getElementById('agentGrid');
    if (grid) grid.innerHTML = H.AGENT_ORDER.map(agentCard).join('');
    const examples = document.getElementById('exampleGrid');
    if (examples) examples.innerHTML = H.AGENT_ORDER.map(exampleCard).join('');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
