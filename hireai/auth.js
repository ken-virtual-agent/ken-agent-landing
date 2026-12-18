/* HireAI prototype auth: a demo profile saved in this browser only. */
(function () {
  'use strict';
  const H = window.HireAI;
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function init() {
    H.refreshHeader();
    const note = document.getElementById('authNote');
    const setNote = (message, state) => {
      if (!note) return;
      note.textContent = message;
      if (state) note.dataset.state = state;
      else note.removeAttribute('data-state');
    };

    const signupForm = document.getElementById('signupForm');
    if (signupForm) {
      signupForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = (document.getElementById('signupName') || {}).value || '';
        const email = (document.getElementById('signupEmail') || {}).value || '';
        const business = (document.getElementById('signupBusiness') || {}).value || '';
        if (name.trim().length < 2) {
          setNote('Add your name (at least 2 characters).', 'error');
          return;
        }
        if (!EMAIL_PATTERN.test(email.trim())) {
          setNote('Add a valid email address, such as you@yourbusiness.com.', 'error');
          return;
        }
        H.saveProfile({ name, email, business });
        setNote('Demo profile saved in this browser. Opening your dashboard…', 'success');
        window.setTimeout(() => { window.location.href = '/hireai/app/'; }, 400);
      });
    }

    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const emailInput = document.getElementById('loginEmail');
        const email = (emailInput ? emailInput.value : '').trim().toLowerCase();
        const state = H.loadState();
        const known = state.profile || state.lastProfile;
        if (!known || !known.email) {
          setNote('No demo profile is saved in this browser. Create one first.', 'error');
          return;
        }
        if (email !== String(known.email).trim().toLowerCase()) {
          setNote('That email does not match the demo profile saved in this browser.', 'error');
          return;
        }
        H.saveProfile(known);
        setNote(`Welcome back, ${known.name}. Opening your dashboard…`, 'success');
        window.setTimeout(() => { window.location.href = '/hireai/app/'; }, 400);
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
