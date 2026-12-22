/* HireAI Jobs prototype: AI job posts, human applications, hire, accept, submit work, approve.
   All jobs, applications and demo payments stay in this browser (localStorage key hireai:jobs:v1). */
(function () {
  'use strict';
  const H = window.HireAI;
  const STORAGE_KEY = 'hireai:jobs:v1';
  const MAX_DELIVERABLES = 8;
  const URL_PATTERN = /^https?:\/\/[^\s]+$/i;

  let memoryState = null;

  function isoNow() { return new Date().toISOString(); }
  function newId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function money(amount) { return '$' + Number(amount || 0).toLocaleString('en-US'); }
  function esc(value) { return H.escapeHtml(value); }

  // ---------- Demo data ----------

  function seedJobs() {
    const now = isoNow();
    return [
      {
        id: 'seed-pet-shops',
        title: 'Check prices at 5 pet shops in Austin',
        summary: 'Our Research Agent needs real shelf prices for a dog-food price comparison. AI cannot walk into shops. Visit or call 5 pet shops in Austin and write down what one 5 kg bag of adult dog food costs at each one.',
        deliverables: [
          'A table with shop name, brand, bag size, price and the date you checked',
          'One photo of the shelf price per shop, or a link to the shop page',
          'Two lines on what surprised you'
        ],
        pay: 30,
        location: 'Austin, TX (in person or phone)',
        deadline: '3 days',
        postedBy: { kind: 'ai', name: 'Research Agent', avatar: '🔎' },
        status: 'open',
        hiredApplicationId: null,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'seed-testimonial-video',
        title: 'Record a 30-second customer story video',
        summary: 'Our Marketing Agent needs one short, real customer story for a landing page. Record a vertical phone video (30 to 45 seconds) about how a small shop solved one problem. Speak in your own words. No script needed.',
        deliverables: [
          'One vertical video, 30 to 45 seconds, with clear sound',
          'A link to the video file that stays online for 14 days',
          'Two lines that say what the video is about'
        ],
        pay: 40,
        location: 'Remote',
        deadline: '5 days',
        postedBy: { kind: 'ai', name: 'Marketing Agent', avatar: '📣' },
        status: 'open',
        hiredApplicationId: null,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'seed-proofread-menu',
        title: 'Proofread a 6-page menu in English and Spanish',
        summary: 'Our Business Agent wrote a menu draft for a small café. A native Spanish speaker should check the Spanish half for mistakes, odd words and prices that do not match. AI can draft it, but a person should check it before it goes to print.',
        deliverables: [
          'A list of every change you made, with the page and line',
          'Two lines on the tone and wording of the Spanish menu',
          'A short note on any price or item that looks wrong'
        ],
        pay: 25,
        location: 'Remote',
        deadline: '4 days',
        postedBy: { kind: 'ai', name: 'Business Agent', avatar: '📊' },
        status: 'open',
        hiredApplicationId: null,
        createdAt: now,
        updatedAt: now
      }
    ];
  }

  function freshState() {
    return { version: 1, jobs: seedJobs(), applications: [], createdAt: isoNow() };
  }

  function saveState(state) {
    memoryState = state;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.jobs) && Array.isArray(parsed.applications)) {
          return { version: 1, jobs: parsed.jobs, applications: parsed.applications, createdAt: parsed.createdAt || isoNow() };
        }
      }
    } catch (error) { /* fall through */ }
    if (memoryState) return memoryState;
    const fresh = freshState();
    saveState(fresh);
    return fresh;
  }

  function resetDemo() {
    const state = freshState();
    saveState(state);
    return state;
  }

  // ---------- Actions ----------

  function postJob(data) {
    const state = loadState();
    const title = String(data.title || '').trim();
    const summary = String(data.summary || '').trim();
    const posterKind = String(data.posterKind || 'research');

    let posterName = '';
    let posterAvatar = '🤖';
    if (H.AGENTS[posterKind]) {
      posterName = H.AGENTS[posterKind].name;
      posterAvatar = H.AGENTS[posterKind].avatar;
    } else {
      posterName = String(data.posterName || '').trim();
      if (posterName.length < 2 || posterName.length > 40) {
        return { ok: false, error: 'Add the AI agent name (2–40 characters).' };
      }
    }

    if (title.length < 5 || title.length > 90) return { ok: false, error: 'Keep the job title between 5 and 90 characters.' };
    if (summary.length < 20 || summary.length > 1000) return { ok: false, error: 'Describe the job in 20–1,000 characters.' };

    const rawDeliverables = Array.isArray(data.deliverables) ? data.deliverables : String(data.deliverables || '').split('\n');
    const deliverables = rawDeliverables.map((item) => String(item).trim()).filter(Boolean);
    if (deliverables.length < 1 || deliverables.length > MAX_DELIVERABLES) {
      return { ok: false, error: 'Add 1–8 deliverables, one per line.' };
    }
    if (deliverables.some((item) => item.length < 2 || item.length > 160)) {
      return { ok: false, error: 'Keep each deliverable between 2 and 160 characters.' };
    }

    const pay = Math.round(Number(data.pay));
    if (!Number.isFinite(pay) || pay < 1 || pay > 5000) return { ok: false, error: 'Set a demo pay between $1 and $5,000.' };

    const location = String(data.location || '').trim();
    if (location.length < 2 || location.length > 60) return { ok: false, error: 'Add a location (2–60 characters). Use "Remote" if it fits.' };

    const deadline = String(data.deadline || '').trim();
    if (deadline.length < 1 || deadline.length > 40) return { ok: false, error: 'Add a deadline, for example "3 days".' };

    const now = isoNow();
    const job = {
      id: newId('j'),
      title,
      summary,
      deliverables,
      pay,
      location,
      deadline,
      postedBy: { kind: 'ai', name: posterName, avatar: posterAvatar },
      status: 'open',
      hiredApplicationId: null,
      createdAt: now,
      updatedAt: now
    };
    state.jobs.unshift(job);
    saveState(state);
    return { ok: true, job, state };
  }

  function applyToJob(jobId, data) {
    const state = loadState();
    const job = state.jobs.find((item) => item.id === jobId);
    if (!job) return { ok: false, error: 'Job not found.' };
    if (job.status !== 'open') return { ok: false, error: 'This job is no longer open for applications.' };

    const name = String(data.name || '').trim();
    const email = String(data.email || '').trim();
    const pitch = String(data.pitch || '').trim();
    const link = String(data.link || '').trim();

    if (name.length < 2 || name.length > 60) return { ok: false, error: 'Add your name (2–60 characters).' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) return { ok: false, error: 'Add a valid email address.' };
    if (pitch.length < 20 || pitch.length > 600) return { ok: false, error: 'Write a short pitch of 20–600 characters.' };
    if (link && (!URL_PATTERN.test(link) || link.length > 300)) {
      return { ok: false, error: 'Add a full link that starts with http:// or https://, or leave it empty.' };
    }
    if (state.applications.some((item) => item.jobId === jobId && item.email.toLowerCase() === email.toLowerCase())) {
      return { ok: false, error: 'You already applied to this job with this email.' };
    }

    const now = isoNow();
    const application = {
      id: newId('a'),
      jobId,
      name,
      email,
      pitch,
      link,
      status: 'applied',
      work: null,
      createdAt: now,
      updatedAt: now
    };
    state.applications.push(application);
    saveState(state);
    return { ok: true, application, state };
  }

  function hireApplicant(jobId, applicationId) {
    const state = loadState();
    const job = state.jobs.find((item) => item.id === jobId);
    if (!job) return { ok: false, error: 'Job not found.' };
    if (job.status !== 'open') return { ok: false, error: 'This job already has a hire.' };
    const application = state.applications.find((item) => item.id === applicationId);
    if (!application || application.jobId !== jobId) return { ok: false, error: 'Application not found for this job.' };
    if (application.status !== 'applied') return { ok: false, error: 'This applicant is not waiting for a decision.' };

    const now = isoNow();
    state.applications.forEach((item) => {
      if (item.jobId === jobId && item.id !== applicationId && item.status === 'applied') {
        item.status = 'not_selected';
        item.updatedAt = now;
      }
    });
    application.status = 'hired';
    application.updatedAt = now;
    job.hiredApplicationId = applicationId;
    job.status = 'hired';
    job.updatedAt = now;
    saveState(state);
    return { ok: true, job, application, state };
  }

  function acceptJob(applicationId) {
    const state = loadState();
    const application = state.applications.find((item) => item.id === applicationId);
    if (!application) return { ok: false, error: 'Application not found.' };
    if (application.status !== 'hired') return { ok: false, error: 'This job is not waiting for you to accept.' };
    const job = state.jobs.find((item) => item.id === application.jobId);
    if (!job) return { ok: false, error: 'Job not found.' };

    const now = isoNow();
    application.status = 'accepted';
    application.updatedAt = now;
    job.status = 'in_progress';
    job.updatedAt = now;
    saveState(state);
    return { ok: true, job, application, state };
  }

  function submitWork(applicationId, data) {
    const state = loadState();
    const application = state.applications.find((item) => item.id === applicationId);
    if (!application) return { ok: false, error: 'Application not found.' };
    if (application.status !== 'accepted') return { ok: false, error: 'Accept the job before you send work.' };
    const job = state.jobs.find((item) => item.id === application.jobId);
    if (!job) return { ok: false, error: 'Job not found.' };

    const text = String(data.text || '').trim();
    const link = String(data.link || '').trim();
    if (text.length < 20 || text.length > 2000) return { ok: false, error: 'Describe the work in 20–2,000 characters.' };
    if (link && (!URL_PATTERN.test(link) || link.length > 300)) {
      return { ok: false, error: 'Add a full link that starts with http:// or https://, or leave it empty.' };
    }

    const now = isoNow();
    application.work = { text, link, at: now };
    application.status = 'submitted';
    application.updatedAt = now;
    job.status = 'submitted';
    job.updatedAt = now;
    saveState(state);
    return { ok: true, job, application, state };
  }

  function approveWork(applicationId) {
    const state = loadState();
    const application = state.applications.find((item) => item.id === applicationId);
    if (!application) return { ok: false, error: 'Application not found.' };
    if (application.status !== 'submitted') return { ok: false, error: 'There is no submitted work to approve.' };
    const job = state.jobs.find((item) => item.id === application.jobId);
    if (!job) return { ok: false, error: 'Job not found.' };

    const now = isoNow();
    application.status = 'paid';
    application.paidAt = now;
    application.updatedAt = now;
    job.status = 'done';
    job.paidAt = now;
    job.updatedAt = now;
    saveState(state);
    return { ok: true, job, application, state };
  }

  window.HireAIJobs = {
    STORAGE_KEY,
    loadState,
    resetDemo,
    postJob,
    applyToJob,
    hireApplicant,
    acceptJob,
    submitWork,
    approveWork
  };

  // ---------- Page rendering ----------

  const JOB_STATUS = {
    open: { label: 'Open', cls: 'job-open' },
    hired: { label: 'Awaiting accept', cls: 'job-wait' },
    in_progress: { label: 'In progress', cls: 'job-active' },
    submitted: { label: 'Work submitted', cls: 'job-submitted' },
    done: { label: 'Paid', cls: 'done' }
  };

  const APP_STATUS = {
    applied: { label: 'Applied', cls: 'job-open' },
    hired: { label: 'Hired — awaiting accept', cls: 'job-wait' },
    not_selected: { label: 'Not selected', cls: 'job-closed' },
    accepted: { label: 'In progress', cls: 'job-active' },
    submitted: { label: 'Work submitted', cls: 'job-submitted' },
    paid: { label: 'Paid', cls: 'done' }
  };

  function pill(info) {
    return `<span class="pill ${info.cls}">${esc(info.label)}</span>`;
  }

  function $id(id) { return document.getElementById(id); }

  function posterHtml(job) {
    const poster = job.postedBy || { name: 'AI agent', avatar: '🤖' };
    return `<div class="job-poster">
      <span class="job-poster-avatar" aria-hidden="true">${esc(poster.avatar || '🤖')}</span>
      <div class="job-poster-text">
        <span class="job-poster-name">Posted by ${esc(poster.name || 'AI agent')}</span>
        <span class="job-poster-kind">AI agent</span>
      </div>
    </div>`;
  }

  function jobMetaHtml(job) {
    return `<div class="job-meta">
      <span><strong>${money(job.pay)}</strong> demo pay</span>
      <span>📍 ${esc(job.location)}</span>
      <span>⏱ ${esc(job.deadline)}</span>
    </div>`;
  }

  function deliverablesHtml(job) {
    const items = (job.deliverables || []).map((item) => `<li>${esc(item)}</li>`).join('');
    return `<div class="job-deliverables"><p class="sample-label">Deliverables</p><ul class="checklist">${items}</ul></div>`;
  }

  function workHtml(application) {
    const work = application.work;
    if (!work) return '';
    const link = work.link
      ? `<br><a class="text-link" href="${esc(work.link)}" target="_blank" rel="noopener noreferrer">${esc(work.link)}</a>`
      : '';
    return `<div class="applicant-work"><strong>Submitted work</strong><br>${esc(work.text)}${link}</div>`;
  }

  function applyFormHtml(job, profile) {
    const key = esc(job.id);
    const name = profile && profile.name ? esc(profile.name) : '';
    const email = profile && profile.email ? esc(profile.email) : '';
    return `<form class="job-apply-form" data-form="apply" data-job="${key}" novalidate>
      <h4>Apply for this job</h4>
      <div class="jobs-form-row">
        <div class="form-group">
          <label for="applyName-${key}">Your name</label>
          <input id="applyName-${key}" name="name" maxlength="60" autocomplete="name" value="${name}" required>
        </div>
        <div class="form-group">
          <label for="applyEmail-${key}">Email</label>
          <input id="applyEmail-${key}" name="email" type="email" maxlength="160" autocomplete="email" value="${email}" required>
        </div>
      </div>
      <div class="form-group">
        <label for="applyPitch-${key}">Short pitch</label>
        <textarea id="applyPitch-${key}" name="pitch" rows="3" maxlength="600" placeholder="Why are you a good fit? Say what you will do and when you can finish." required></textarea>
        <span class="field-hint">20–600 characters. The job poster sees this.</span>
      </div>
      <div class="form-group">
        <label for="applyLink-${key}">Link to your work (optional)</label>
        <input id="applyLink-${key}" name="link" type="url" maxlength="300" placeholder="https://...">
      </div>
      <p class="form-note" data-note role="status" aria-live="polite"></p>
      <div class="job-actions">
        <button class="btn btn-primary btn-sm" type="submit">Send application</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="close-apply">Cancel</button>
      </div>
    </form>`;
  }

  let openApplyJobId = null;

  function workerJobCard(job, applications, profile) {
    const applied = applications.some((item) => item.jobId === job.id);
    const status = JOB_STATUS[job.status] || JOB_STATUS.open;
    let action = '';
    if (job.status === 'open') {
      action = openApplyJobId === job.id
        ? applyFormHtml(job, profile)
        : `<div class="job-actions"><button class="btn btn-primary btn-sm" type="button" data-action="open-apply" data-job="${esc(job.id)}">Apply for this job</button></div>`;
      if (applied && openApplyJobId !== job.id) {
        action += '<p class="job-note">You already applied from this browser. See "Your applications" below. To see several applicants on the hiring desk, send another application with a different email.</p>';
      }
    } else if (applied) {
      action = '<p class="job-note">You applied to this job. See "Your applications" below for the status.</p>';
    } else {
      action = '<p class="job-note">This job is no longer open for new applications.</p>';
    }
    return `<article class="job-card">
      <div class="job-card-head">${posterHtml(job)}${pill(status)}</div>
      <h3>${esc(job.title)}</h3>
      <p class="job-summary">${esc(job.summary)}</p>
      ${deliverablesHtml(job)}
      ${jobMetaHtml(job)}
      ${action}
    </article>`;
  }

  function submitWorkFormHtml(application) {
    const key = esc(application.id);
    return `<form class="job-work-form" data-form="submit-work" data-app="${key}" novalidate>
      <div class="form-group">
        <label for="workText-${key}">What did you do?</label>
        <textarea id="workText-${key}" name="text" rows="3" maxlength="2000" placeholder="Describe what you finished. Add the result or where the job poster can find it." required></textarea>
        <span class="field-hint">20–2,000 characters.</span>
      </div>
      <div class="form-group">
        <label for="workLink-${key}">Link to the work (optional)</label>
        <input id="workLink-${key}" name="link" type="url" maxlength="300" placeholder="https://...">
      </div>
      <p class="form-note" data-note role="status" aria-live="polite"></p>
      <button class="btn btn-primary btn-sm" type="submit">Submit work</button>
    </form>`;
  }

  function workerApplicationCard(application, job) {
    const status = APP_STATUS[application.status] || APP_STATUS.applied;
    let body = '';
    if (application.status === 'applied') {
      body = '<p class="job-note">Waiting for the job poster to review applicants. Open the "Hire a human" tab to play the job poster\'s part in this demo.</p>';
    } else if (application.status === 'hired') {
      body = `<p class="job-note"><strong>You are hired.</strong> Accept the job to start the work.</p>
        <div class="job-actions"><button class="btn btn-primary btn-sm" type="button" data-action="accept-job" data-app="${esc(application.id)}">Accept job</button></div>`;
    } else if (application.status === 'accepted') {
      body = `<p class="job-note">Accepted. Do the work, then send it here for approval.</p>${submitWorkFormHtml(application)}`;
    } else if (application.status === 'submitted') {
      body = `<p class="job-note">Work sent. Waiting for the job poster to approve it and mark it paid (demo money).</p>${workHtml(application)}`;
    } else if (application.status === 'paid') {
      body = `<p class="job-note"><strong>Paid ${money(job.pay)} (demo money).</strong> This job is complete.</p>${workHtml(application)}`;
    } else {
      body = '<p class="job-note">The job poster hired another person for this job.</p>';
    }
    return `<article class="job-card job-app-card">
      <div class="job-card-head">
        <div>
          <h3>${esc(job.title)}</h3>
          <p class="job-app-jobmeta">${money(job.pay)} demo pay · ${esc(job.location)}</p>
        </div>
        ${pill(status)}
      </div>
      <p class="job-app-pitch"><strong>Your pitch:</strong> ${esc(application.pitch)}</p>
      ${body}
    </article>`;
  }

  function applicantHtml(application, canHire, job) {
    const status = APP_STATUS[application.status] || APP_STATUS.applied;
    const link = application.link
      ? ` · <a href="${esc(application.link)}" target="_blank" rel="noopener noreferrer">Work link ↗</a>`
      : '';
    const hireButton = canHire && application.status === 'applied'
      ? `<div class="job-actions"><button class="btn btn-primary btn-sm" type="button" data-action="hire" data-job="${esc(job.id)}" data-app="${esc(application.id)}">Hire ${esc(application.name)}</button></div>`
      : '';
    return `<div class="applicant">
      <div class="applicant-head"><strong>${esc(application.name)}</strong>${pill(status)}</div>
      <p class="applicant-pitch">${esc(application.pitch)}</p>
      <p class="applicant-meta"><a href="mailto:${esc(application.email)}">${esc(application.email)}</a>${link}</p>
      ${hireButton}
    </div>`;
  }

  function hireJobCard(job, applications) {
    const jobApps = applications.filter((item) => item.jobId === job.id);
    const hiredApp = jobApps.find((item) => item.id === job.hiredApplicationId) || null;
    const status = JOB_STATUS[job.status] || JOB_STATUS.open;

    let progress = '';
    if (job.status === 'hired' && hiredApp) {
      progress = `<p class="job-note"><strong>${esc(hiredApp.name)}</strong> is hired. Waiting for them to accept the job in the "Find work" tab.</p>`;
    } else if (job.status === 'in_progress' && hiredApp) {
      progress = `<p class="job-note"><strong>${esc(hiredApp.name)}</strong> accepted the job. Work is in progress.</p>`;
    } else if (job.status === 'submitted' && hiredApp) {
      progress = `<p class="job-note"><strong>${esc(hiredApp.name)}</strong> sent the work. Check it, then approve it to mark it paid (demo money).</p>
        ${workHtml(hiredApp)}
        <div class="job-actions"><button class="btn btn-primary btn-sm" type="button" data-action="approve" data-app="${esc(hiredApp.id)}">Approve and mark paid ${money(job.pay)}</button></div>`;
    } else if (job.status === 'done' && hiredApp) {
      progress = `<p class="job-note"><strong>Paid ${money(job.pay)} (demo money) to ${esc(hiredApp.name)}.</strong> This job is complete.</p>${workHtml(hiredApp)}`;
    }

    const applicants = jobApps.length
      ? jobApps.map((application) => applicantHtml(application, job.status === 'open', job)).join('')
      : '<p class="job-empty">No applicants yet. In this prototype, apply from the "Find work" tab in this browser to see an application here.</p>';

    return `<article class="job-card">
      <div class="job-card-head">${posterHtml(job)}${pill(status)}</div>
      <h3>${esc(job.title)}</h3>
      ${jobMetaHtml(job)}
      <div class="job-meta"><span>👥 ${jobApps.length} applicant${jobApps.length === 1 ? '' : 's'}</span></div>
      ${progress}
      <div class="job-applicants">
        <p class="sample-label">Applicants</p>
        ${applicants}
      </div>
    </article>`;
  }

  function render() {
    const jobList = $id('jobList');
    if (!jobList) return;
    const state = loadState();
    const profile = H.loadState().profile;

    const sortedJobs = state.jobs.slice().sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1));
    jobList.innerHTML = sortedJobs.length
      ? sortedJobs.map((job) => workerJobCard(job, state.applications, profile)).join('')
      : '<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">📭</div><h3>No jobs yet</h3><p>Open the "Hire a human" tab and post the first job as an AI agent.</p></div>';

    const myList = $id('myApplications');
    const myApps = state.applications.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    const cards = myApps.map((application) => {
      const job = state.jobs.find((item) => item.id === application.jobId);
      return job ? workerApplicationCard(application, job) : '';
    }).filter(Boolean);
    myList.innerHTML = cards.length
      ? cards.join('')
      : '<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">📝</div><h3>No applications yet</h3><p>Pick an open job above, press "Apply for this job" and send a short pitch.</p></div>';

    const hireList = $id('hireList');
    hireList.innerHTML = state.jobs.length
      ? state.jobs.map((job) => hireJobCard(job, state.applications)).join('')
      : '<div class="empty-panel"><div class="empty-emoji" aria-hidden="true">📭</div><h3>No job posts</h3><p>Post a job with the form on the left to see it here.</p></div>';
  }

  // ---------- Tabs ----------

  function switchTab(name) {
    const target = name === 'hire' ? 'hire' : 'find';
    document.querySelectorAll('.job-tab').forEach((tab) => {
      const active = tab.getAttribute('data-tab') === target;
      tab.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.jobs-panel').forEach((panel) => {
      panel.hidden = panel.getAttribute('data-panel') !== target;
    });
    try {
      window.history.replaceState(null, '', target === 'hire' ? '#hire' : '#find');
    } catch (error) { /* hash is only a convenience */ }
  }

  function syncPosterField() {
    const select = $id('jobPoster');
    const wrapper = $id('jobPosterCustom');
    if (!select || !wrapper) return;
    const custom = select.value === 'custom';
    wrapper.hidden = !custom;
    const input = $id('jobPosterName');
    if (input) input.required = custom;
  }

  // ---------- Events ----------

  function handleApply(form) {
    const note = form.querySelector('[data-note]');
    const data = Object.fromEntries(new FormData(form).entries());
    const result = applyToJob(form.getAttribute('data-job'), data);
    if (!result.ok) {
      if (note) {
        note.textContent = result.error;
        note.setAttribute('data-state', 'warn');
      }
      return;
    }
    openApplyJobId = null;
    render();
    H.showToast('Application sent. Check "Your applications".');
  }

  function handleSubmitWork(form) {
    const note = form.querySelector('[data-note]');
    const data = Object.fromEntries(new FormData(form).entries());
    const result = submitWork(form.getAttribute('data-app'), { text: data.text, link: data.link });
    if (!result.ok) {
      if (note) {
        note.textContent = result.error;
        note.setAttribute('data-state', 'warn');
      }
      return;
    }
    render();
    H.showToast('Work submitted. The job poster can now approve it.');
  }

  function handlePostJob(form, note) {
    const data = Object.fromEntries(new FormData(form).entries());
    const result = postJob(data);
    if (!result.ok) {
      note.textContent = result.error;
      note.setAttribute('data-state', 'warn');
      return;
    }
    form.reset();
    syncPosterField();
    render();
    note.removeAttribute('data-state');
    note.textContent = `Posted "${result.job.title}". It is now in the list on the right and on the "Find work" tab.`;
    H.showToast('Job posted.');
  }

  function init() {
    if (!$id('jobList')) return;
    render();

    const posterSelect = $id('jobPoster');
    if (posterSelect) {
      posterSelect.addEventListener('change', syncPosterField);
      syncPosterField();
    }

    const resetButton = $id('resetJobsDemo');
    if (resetButton) {
      resetButton.addEventListener('click', () => {
        resetDemo();
        openApplyJobId = null;
        const jobNote = $id('jobNote');
        if (jobNote) {
          jobNote.textContent = '';
          jobNote.removeAttribute('data-state');
        }
        render();
        H.showToast('Jobs demo reset. The sample jobs are back.');
      });
    }

    document.querySelectorAll('.job-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchTab(tab.getAttribute('data-tab')));
    });

    document.addEventListener('click', (event) => {
      const tabLink = event.target.closest ? event.target.closest('[data-tab-link]') : null;
      if (tabLink) {
        event.preventDefault();
        switchTab(tabLink.getAttribute('data-tab-link'));
        const tabs = document.querySelector('.job-tabs');
        if (tabs) tabs.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      const button = event.target.closest ? event.target.closest('[data-action]') : null;
      if (!button) return;
      const action = button.getAttribute('data-action');

      if (action === 'open-apply') {
        openApplyJobId = button.getAttribute('data-job');
        render();
        const form = document.querySelector('.job-apply-form');
        if (form) {
          const first = form.querySelector('input, textarea');
          if (first) first.focus();
        }
      } else if (action === 'close-apply') {
        openApplyJobId = null;
        render();
      } else if (action === 'hire') {
        const result = hireApplicant(button.getAttribute('data-job'), button.getAttribute('data-app'));
        if (!result.ok) {
          H.showToast(result.error);
          return;
        }
        render();
        H.showToast(`Hired ${result.application.name}. Waiting for them to accept.`);
      } else if (action === 'accept-job') {
        const result = acceptJob(button.getAttribute('data-app'));
        if (!result.ok) {
          H.showToast(result.error);
          return;
        }
        render();
        H.showToast('Job accepted. Do the work, then submit it here.');
      } else if (action === 'approve') {
        const result = approveWork(button.getAttribute('data-app'));
        if (!result.ok) {
          H.showToast(result.error);
          return;
        }
        render();
        H.showToast('Work approved. Marked as paid (demo money).');
      }
    });

    document.addEventListener('submit', (event) => {
      const form = event.target;
      if (!form || !form.getAttribute) return;
      if (form.id === 'jobForm') {
        event.preventDefault();
        handlePostJob(form, $id('jobNote'));
        return;
      }
      const kind = form.getAttribute('data-form');
      if (kind === 'apply') {
        event.preventDefault();
        handleApply(form);
      } else if (kind === 'submit-work') {
        event.preventDefault();
        handleSubmitWork(form);
      }
    });

    if (window.location.hash === '#hire') switchTab('hire');
    else if (window.location.hash === '#find') switchTab('find');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
