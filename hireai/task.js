/* HireAI prototype task page: runs a task, shows the thread, handles follow-ups. */
(function () {
  'use strict';
  const H = window.HireAI;
  let running = false;
  let taskId = '';

  function fmtDate(iso) {
    const date = iso ? new Date(iso) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function fmtTime(iso) {
    const date = iso ? new Date(iso) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  function findTaskId() {
    const match = window.location.pathname.match(/\/hireai\/app\/task\/([^/]+)\/?$/);
    if (match) {
      try { return decodeURIComponent(match[1]); } catch (error) { return match[1]; }
    }
    return new URLSearchParams(window.location.search).get('id') || '';
  }

  function setContentVisible(visible) {
    const content = document.getElementById('taskContent');
    const missing = document.getElementById('taskMissing');
    if (content) content.hidden = !visible;
    if (missing) missing.hidden = visible;
  }

  function threadErrorMessage(task) {
    if (!task || task.status !== 'failed') return '';
    const refund = task.refunded ? ` ${H.creditsLabel(task.refundedAmount || H.pendingCost(task))} went back to your demo wallet.` : '';
    return `${task.error || 'The agent could not finish this task.'}${refund}`;
  }

  function render() {
    const state = H.refreshHeader();
    const task = state.tasks.find((item) => item.id === taskId) || null;
    if (!task) {
      setContentVisible(false);
      return;
    }
    setContentVisible(true);

    const agent = H.AGENTS[task.agent] || { name: 'AI agent', avatar: '🤖', role: 'AI agent' };
    document.title = `${task.title || 'Task'} — ${agent.name} — HireAI`;

    const header = document.getElementById('taskHeader');
    if (header) {
      header.innerHTML = `
        <div class="task-title-row">
          <div class="agent-avatar agent-avatar-md" aria-hidden="true">${H.escapeHtml(agent.avatar)}</div>
          <div>
            <p class="kicker">${H.escapeHtml(agent.name)}</p>
            <h1>${H.escapeHtml(task.title || 'Untitled task')}</h1>
            <p class="task-meta">
              <span class="pill ${H.escapeHtml(task.status)}">${task.status === 'working' ? 'Working' : task.status === 'done' ? 'Result ready' : 'Failed'}</span>
              <span>Started ${H.escapeHtml(fmtDate(task.createdAt))}</span>
              <span>· ${H.creditsLabel(H.taskSpent(task))} spent</span>
            </p>
          </div>
        </div>`;
    }

    const thread = document.getElementById('thread');
    if (thread) {
      const turns = task.messages.map((message) => {
        const isUser = message.role === 'user';
        return `
          <div class="thread-turn ${isUser ? 'user' : 'assistant'}">
            <p class="bubble-label">${isUser ? 'You' : H.escapeHtml(agent.name)}${message.at ? ` · ${H.escapeHtml(fmtTime(message.at))}` : ''}${isUser && Number.isFinite(message.cost) ? ` · ${H.creditsLabel(message.cost)}` : ''}</p>
            <div class="bubble rich">${H.markdownToHtml(message.content)}</div>
          </div>`;
      }).join('');
      const working = task.status === 'working'
        ? `<div class="thread-turn assistant">
             <p class="bubble-label">${H.escapeHtml(agent.name)}</p>
             <div class="bubble rich working-bubble"><span class="working-dots">Working on it</span><span class="muted small"> This can take up to a minute. If it fails, your credits go back.</span></div>
           </div>`
        : '';
      thread.innerHTML = turns + working;
    }

    const errorBox = document.getElementById('threadError');
    if (errorBox) {
      if (task.status === 'failed') {
        const retryCost = H.pendingCost(task);
        errorBox.hidden = false;
        errorBox.innerHTML = `
          <p>${H.escapeHtml(threadErrorMessage(task))}</p>
          <div class="thread-error-actions">
            <button class="btn btn-primary btn-sm" type="button" id="retryBtn">Try again · ${H.creditsLabel(retryCost)}</button>
            <span class="field-hint" id="retryNote" role="status" aria-live="polite"></span>
          </div>`;
        const retryBtn = document.getElementById('retryBtn');
        if (retryBtn) {
          retryBtn.addEventListener('click', () => {
            const result = H.retryTask(taskId);
            if (!result.ok) {
              const retryNote = document.getElementById('retryNote');
              if (retryNote) retryNote.textContent = result.error;
              return;
            }
            render();
          });
        }
      } else {
        errorBox.hidden = true;
        errorBox.innerHTML = '';
      }
    }

    const followupForm = document.getElementById('followupForm');
    const followupHint = document.getElementById('followupHint');
    if (followupForm) followupForm.hidden = task.status !== 'done';
    if (followupHint) followupHint.hidden = task.status !== 'done';

    const downloadBtn = document.getElementById('downloadResult');
    const copyBtn = document.getElementById('copyResult');
    const hasResult = task.messages.some((message) => message.role === 'assistant');
    if (downloadBtn) downloadBtn.disabled = !hasResult;
    if (copyBtn) copyBtn.disabled = !hasResult;

    const resultNote = document.getElementById('resultNote');
    if (resultNote) {
      if (task.status === 'working') {
        resultNote.textContent = 'The agent is still working on this task.';
      } else if (task.status === 'failed') {
        resultNote.textContent = hasResult ? 'The last follow-up failed. Your earlier result is still here.' : 'No result yet. Fix the error in the thread, then try again.';
      } else {
        const lastAssistant = [...task.messages].reverse().find((message) => message.role === 'assistant');
        resultNote.textContent = lastAssistant ? `Last reply ${fmtDate(lastAssistant.at)}. Download it or copy it into your work.` : 'Your result is ready.';
      }
    }

    const info = document.getElementById('taskInfoCard');
    if (info) {
      info.innerHTML = `
        <h2 class="card-title">Task details</h2>
        <div class="credit-row"><span>Agent</span><strong>${H.escapeHtml(agent.name)}</strong></div>
        <div class="credit-row"><span>Credits spent</span><strong>${H.creditsLabel(H.taskSpent(task))}</strong></div>
        <div class="credit-row"><span>Follow-up</span><strong>${H.creditsLabel(task.followUpCost || 1)}</strong></div>
        <div class="credit-row"><span>Wallet left</span><strong>${H.creditsLabel(state.credits)}</strong></div>
        <p class="field-hint">Prototype tasks are saved in this browser only. AI-generated results can be wrong: check facts before you use them.</p>`;
    }

    if (task.status === 'working') {
      window.setTimeout(runPending, 50);
    }
  }

  async function runPending() {
    if (running) return;
    const task = H.getTask(taskId);
    if (!task || task.status !== 'working') return;

    running = true;
    const kind = task.messages.filter((message) => message.role === 'user').length > 1 ? 'followup' : 'task';
    const history = task.messages.map((message) => ({ role: message.role, content: message.content }));

    try {
      const reply = await H.requestAgentReply(task.agent, kind, history);
      H.completeTask(taskId, reply);
    } catch (error) {
      H.failTask(taskId, error && error.message ? error.message : 'The agent is unavailable right now.');
    } finally {
      running = false;
      render();
    }
  }

  function buildMarkdown(task) {
    const agent = H.AGENTS[task.agent] || { name: 'AI agent' };
    const lines = [
      `# ${task.title || 'HireAI task'}`,
      '',
      `Agent: ${agent.name}`,
      `Created: ${fmtDate(task.createdAt)}`,
      `Credits spent: ${H.taskSpent(task)}`,
      '',
      '---',
      ''
    ];
    for (const message of task.messages) {
      lines.push(message.role === 'user' ? '## Your message' : `## ${agent.name}`);
      lines.push('');
      lines.push(message.content);
      lines.push('');
    }
    lines.push('---');
    lines.push('');
    lines.push('Generated with HireAI (prototype). AI-generated draft. Check facts and figures before you use it.');
    return lines.join('\n');
  }

  function init() {
    taskId = findTaskId();
    const downloadBtn = document.getElementById('downloadResult');
    const copyBtn = document.getElementById('copyResult');
    const followupForm = document.getElementById('followupForm');
    const followupInput = document.getElementById('followupInput');
    const followupNote = document.getElementById('followupNote');

    if (downloadBtn) {
      downloadBtn.addEventListener('click', () => {
        const task = H.getTask(taskId);
        if (!task) return;
        const safeName = (task.agent || 'agent') + '-' + task.id + '.md';
        H.downloadText(safeName, buildMarkdown(task));
        H.showToast('Result downloaded.');
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const task = H.getTask(taskId);
        if (!task) return;
        const reply = [...task.messages].reverse().find((message) => message.role === 'assistant');
        if (!reply) return;
        try {
          await navigator.clipboard.writeText(reply.content);
          H.showToast('Result copied.');
        } catch (error) {
          H.showToast('Copy failed. Open the thread and select the text instead.');
        }
      });
    }

    if (followupForm && followupInput) {
      followupForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (followupNote) { followupNote.textContent = ''; followupNote.removeAttribute('data-state'); }
        const result = H.sendFollowUp(taskId, followupInput.value);
        if (!result.ok) {
          if (followupNote) {
            followupNote.textContent = result.error;
            followupNote.dataset.state = 'error';
          }
          return;
        }
        followupInput.value = '';
        render();
      });
    }

    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
