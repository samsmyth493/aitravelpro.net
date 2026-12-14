/*
 * PostEngine sign-in, powered by Supabase Auth.
 * Needs, in this order: the supabase-js browser build, auth-config.js, then this file.
 * Handles: log in, sign up (with email confirmation), forgotten password,
 * choosing a new password, the account page, changing password and logging out.
 */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var base = location.origin + location.pathname.replace(/[^\/]*$/, '');
  var params = new URLSearchParams(location.search);
  var hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  var linkError = hashParams.get('error_description') || params.get('error_description');

  // ---------- small helpers ----------
  function say(text, kind, el) {
    el = el || $('[data-auth-msg]');
    if (!el) return;
    el.textContent = text;
    el.className = 'auth-msg show ' + (kind || 'error');
    if (kind !== 'success') el.setAttribute('role', 'alert'); else el.setAttribute('role', 'status');
  }
  function clear(el) {
    el = el || $('[data-auth-msg]');
    if (el) { el.textContent = ''; el.className = 'auth-msg'; }
  }
  function busy(form, on) {
    var b = form.querySelector('button[type="submit"]');
    if (!b) return;
    if (!b.dataset.label) b.dataset.label = b.textContent;
    b.disabled = on;
    b.textContent = on ? (b.dataset.busy || 'Please wait…') : b.dataset.label;
  }
  var leaving = false;
  function go(page) {
    if (leaving) return; // only one redirect, even if two events ask for one
    leaving = true;
    location.replace(base + page);
  }
  function nextPage() {
    var n = params.get('next') || '';
    return /^[a-z0-9-]+\.html$/.test(n) ? n : 'account.html';
  }
  function field(form, name) {
    var el = form.elements[name];
    return el ? String(el.value).trim() : '';
  }
  function valid(form) {
    if (form.checkValidity()) return true;
    form.reportValidity();
    return false;
  }
  function lockAll(text) {
    document.querySelectorAll('form[data-auth]').forEach(function (f) {
      f.querySelectorAll('input, select, button').forEach(function (i) { i.disabled = true; });
    });
    var loading = $('[data-auth-loading]');
    if (loading) loading.hidden = true;
    say(text, 'error');
  }
  function friendly(err) {
    var m = (err && (err.message || err.msg || err.error_description)) || '';
    var code = (err && (err.code || err.error_code)) || '';
    if (code === 'invalid_credentials' || /invalid login credentials/i.test(m))
      return 'That email and password don’t match. Try again, or reset your password.';
    if (code === 'email_not_confirmed' || /email not confirmed/i.test(m))
      return 'Please confirm your email first. Check your inbox for the link we sent.';
    if (code === 'user_already_exists' || code === 'email_exists' || /already (been )?registered/i.test(m))
      return 'There’s already an account with this email. Log in instead.';
    if (code === 'weak_password' || /password should/i.test(m))
      return 'Please choose a stronger password, with at least 8 characters.';
    if (code === 'same_password')
      return 'Your new password must be different from your current one.';
    if (/rate limit/i.test(code + ' ' + m))
      return 'Too many attempts. Please wait a minute and try again.';
    if (code === 'signup_disabled')
      return 'New sign-ups are closed at the moment.';
    if (/failed to fetch|network|load failed/i.test(m))
      return 'We couldn’t reach the sign-in service. Check your connection and try again.';
    return m || 'Something went wrong. Please try again.';
  }
  function keyKind(key) {
    if (/^sb_secret_/.test(key)) return 'secret';
    if (/^eyJ/.test(key)) {
      try {
        var p = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(p)).role === 'service_role' ? 'secret' : 'public';
      } catch (e) { return 'public'; }
    }
    return 'public';
  }

  // ---------- set-up checks ----------
  var cfg = window.POSTENGINE_AUTH || {};
  var url = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
  var key = String(cfg.supabaseKey || '');
  if (!url || !key || /YOUR_SUPABASE/.test(url + key)) {
    lockAll('Sign-in isn’t set up yet: add your Supabase project URL and publishable key to auth-config.js.');
    return;
  }
  if (keyKind(key) === 'secret') {
    lockAll('auth-config.js holds a secret key. Replace it with your publishable key, and rotate the secret key in Supabase straight away.');
    return;
  }
  if (!window.supabase || !window.supabase.createClient) {
    lockAll('We couldn’t load the sign-in service. Check your connection and refresh the page.');
    return;
  }

  // "Keep me logged in": remembered sessions live in localStorage, others only for this browser tab.
  var REMEMBER = 'postengine-remember';
  function remember() { try { return localStorage.getItem(REMEMBER) !== '0'; } catch (e) { return true; } }
  var storage = {
    getItem: function (k) {
      try { return localStorage.getItem(k) || sessionStorage.getItem(k); } catch (e) { return null; }
    },
    setItem: function (k, v) {
      try {
        if (remember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); }
        else { sessionStorage.setItem(k, v); localStorage.removeItem(k); }
      } catch (e) { /* storage blocked: session lasts for this page only */ }
    },
    removeItem: function (k) {
      try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* ignore */ }
    }
  };

  var sb = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: storage }
  });
  window.postengineAuth = sb; // available to future app code on these pages

  var NOTICES = {
    'expired': ['That link has expired or was already used. Log in, or request a new link.', 'error'],
    'signed-out': ['You’ve been logged out.', 'success'],
    'password-updated': ['Your password has been updated.', 'success'],
    'login-required': ['Please log in to see that page.', 'error']
  };
  var notice = NOTICES[params.get('notice')];

  // ---------- log in ----------
  var loginForm = $('#login-form');
  if (loginForm) {
    if (notice) say(notice[0], notice[1]);
    else if (linkError) say(NOTICES.expired[0], 'error');
    sb.auth.getSession().then(function (r) { if (r.data && r.data.session) go(nextPage()); });
    loginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!valid(loginForm)) return;
      clear();
      var keep = loginForm.elements.remember ? loginForm.elements.remember.checked : true;
      try { localStorage.setItem(REMEMBER, keep ? '1' : '0'); } catch (err) { /* ignore */ }
      busy(loginForm, true);
      var res = await sb.auth.signInWithPassword({ email: field(loginForm, 'email'), password: loginForm.elements.password.value });
      if (res.error) { busy(loginForm, false); say(friendly(res.error)); return; }
      go(nextPage());
    });
  }

  // ---------- sign up ----------
  var signupForm = $('#signup-form');
  if (signupForm) {
    sb.auth.getSession().then(function (r) { if (r.data && r.data.session) go('account.html'); });
    var lastEmail = '';
    signupForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!valid(signupForm)) return;
      clear();
      busy(signupForm, true);
      lastEmail = field(signupForm, 'email');
      var res = await sb.auth.signUp({
        email: lastEmail,
        password: signupForm.elements.password.value,
        options: {
          emailRedirectTo: base + 'account.html',
          data: {
            full_name: field(signupForm, 'name'),
            company: field(signupForm, 'company'),
            team_size: field(signupForm, 'size')
          }
        }
      });
      busy(signupForm, false);
      if (res.error) { say(friendly(res.error)); return; }
      if (res.data && res.data.session) { go('account.html'); return; }
      // Email confirmation is on: show the "check your inbox" panel.
      $('#signup-email').textContent = lastEmail;
      signupForm.hidden = true;
      var intro = $('#signup-intro'); if (intro) intro.hidden = true;
      $('#signup-done').hidden = false;
      $('#signup-done').focus();
    });
    var resend = $('#resend-confirmation');
    if (resend) resend.addEventListener('click', async function () {
      var out = $('#resend-msg');
      resend.disabled = true;
      var res = await sb.auth.resend({ type: 'signup', email: lastEmail, options: { emailRedirectTo: base + 'account.html' } });
      say(res.error ? friendly(res.error) : 'Sent again. It can take a minute or two to arrive.', res.error ? 'error' : 'success', out);
      setTimeout(function () { resend.disabled = false; }, 30000);
    });
  }

  // ---------- forgotten password ----------
  var forgotForm = $('#forgot-form');
  if (forgotForm) {
    if (notice) say(notice[0], notice[1]);
    forgotForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!valid(forgotForm)) return;
      clear();
      busy(forgotForm, true);
      var email = field(forgotForm, 'email');
      var res = await sb.auth.resetPasswordForEmail(email, { redirectTo: base + 'reset-password.html' });
      busy(forgotForm, false);
      if (res.error && /rate limit/i.test((res.error.code || '') + ' ' + res.error.message)) { say(friendly(res.error)); return; }
      if (res.error && /failed to fetch|network/i.test(res.error.message || '')) { say(friendly(res.error)); return; }
      // Same reply whether or not the account exists, so the form can't be used to check emails.
      say('If there’s an account for ' + email + ', we’ve sent it a link to choose a new password. The link works once.', 'success');
      forgotForm.reset();
    });
  }

  // ---------- choose a new password (from the email link) ----------
  var resetForm = $('#reset-form');
  if (resetForm) {
    var loading = $('[data-auth-loading]');
    sb.auth.getSession().then(function (r) {
      if (loading) loading.hidden = true;
      if (!r.data || !r.data.session) {
        $('#reset-invalid').hidden = false;
        return;
      }
      resetForm.hidden = false;
      resetForm.elements.password.focus();
    });
    resetForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!valid(resetForm)) return;
      clear();
      if (resetForm.elements.password.value !== resetForm.elements.confirm.value) { say('The two passwords don’t match.'); return; }
      busy(resetForm, true);
      var res = await sb.auth.updateUser({ password: resetForm.elements.password.value });
      busy(resetForm, false);
      if (res.error) { say(friendly(res.error)); return; }
      go('account.html?notice=password-updated');
    });
  }

  // ---------- account page ----------
  var accountRoot = $('#account-root');
  if (accountRoot) {
    var headerLogin = document.querySelector('.header-actions a[href="login.html"]');
    sb.auth.getSession().then(async function (r) {
      var session = r.data && r.data.session;
      if (!session) { go(linkError ? 'login.html?notice=expired' : 'login.html?notice=login-required&next=account.html'); return; }
      var u = await sb.auth.getUser();
      var user = (u.data && u.data.user) || session.user;
      if (u.error || !user) { await sb.auth.signOut({ scope: 'local' }); go('login.html?notice=login-required&next=account.html'); return; }
      var meta = user.user_metadata || {};
      var name = meta.full_name || '';
      accountRoot.querySelectorAll('[data-field]').forEach(function (el) {
        var f = el.getAttribute('data-field'), v = '';
        if (f === 'greeting') v = name ? name.split(' ')[0] : 'there';
        else if (f === 'name') v = name || 'Not set';
        else if (f === 'email') v = user.email || '';
        else if (f === 'company') v = meta.company || 'Not set';
        else if (f === 'team') v = meta.team_size || 'Not set';
        else if (f === 'since') v = user.created_at ? new Date(user.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
        el.textContent = v;
      });
      if (headerLogin) { headerLogin.textContent = 'Account'; headerLogin.href = 'account.html'; headerLogin.setAttribute('aria-current', 'page'); }
      document.querySelectorAll('a.btn-primary[href="signup.html"]').forEach(function (a) { a.hidden = true; });
      $('[data-auth-loading]').hidden = true;
      $('#account-view').hidden = false;
      if (notice) say(notice[0], notice[1]);
    });

    sb.auth.onAuthStateChange(function (event) {
      if (event === 'SIGNED_OUT') go('login.html?notice=signed-out');
    });

    var out = $('#logout');
    if (out) out.addEventListener('click', async function () {
      out.disabled = true;
      await sb.auth.signOut();
      go('login.html?notice=signed-out');
    });

    var pwForm = $('#password-form');
    if (pwForm) pwForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var m = $('#password-msg');
      if (!valid(pwForm)) return;
      clear(m);
      if (pwForm.elements.password.value !== pwForm.elements.confirm.value) { say('The two passwords don’t match.', 'error', m); return; }
      busy(pwForm, true);
      var res = await sb.auth.updateUser({ password: pwForm.elements.password.value });
      busy(pwForm, false);
      if (res.error) { say(friendly(res.error), 'error', m); return; }
      pwForm.reset();
      say('Your password has been updated.', 'success', m);
    });
  }
})();
