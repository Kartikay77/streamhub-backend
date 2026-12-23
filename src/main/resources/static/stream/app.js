'use strict';

const byId = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const panel = byId('body');
const search = byId('search');
const results = byId('results');
const pages = byId('pages');
const statusLine = byId('status');
const views = {browse: 'Discover films', saved: 'Your favorites', plans: 'Membership'};
let token = '';
let revision = 0;
let pending = false;

function element(tag, text, parent, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

function button(parent, label, action, style) {
  const node = element('button', label, parent, style);
  node.type = 'button';
  node.onclick = action;
  return node;
}

async function api(path, method = 'GET', data) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + path, {method, headers, body: JSON.stringify(data)});
  if (!response.ok) {
    if (path === 'auth/login') throw Error('Could not sign in. Check your email and password.');
    if (response.status === 401 || response.status === 403) {
      throw Error('Access denied. Sign out and sign in again.');
    }
    throw Error('Request failed (' + response.status + '). Please check your details and retry.');
  }
  return response.status === 204 ? null : response.json();
}

function openPanel(title) {
  panel.replaceChildren();
  byId('title').textContent = title;
  byId('error').textContent = '';
  if (!dialog.open) dialog.showModal();
}

byId('close').onclick = () => dialog.close();
dialog.oncancel = event => { if (pending) event.preventDefault(); };

async function submit(task) {
  if (pending) return;
  pending = true;
  const controls = dialog.querySelectorAll('button,input');
  controls.forEach(node => node.disabled = true);
  byId('error').textContent = '';
  try {
    await task();
  } catch (error) {
    byId('error').textContent = error.message;
  } finally {
    pending = false;
    controls.forEach(node => node.disabled = false);
  }
}

function login(next, register = false) {
  const label = register ? 'Create account' : 'Sign in';
  openPanel(label);
  const form = element('form', '', panel);
  for (const key of register ? ['name', 'email', 'password'] : ['email', 'password']) {
    const field = element('label', key[0].toUpperCase() + key.slice(1), form);
    const input = element('input', '', field);
    input.type = key === 'name' ? 'text' : key;
    input.name = key;
    input.required = true;
    input.autocomplete = key === 'password' ? (register ? 'new-password' : 'current-password') : key;
  }
  element('button', label, form, 'primary');
  button(form, register ? 'Use existing account' : 'Create account', () => login(next, !register));
  form.onsubmit = event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    submit(async () => {
      if (register) {
        await api('auth/register', 'POST', data);
        login(next);
        element('p', 'Account created. Sign in to continue.', panel);
        return;
      }
      const response = await api('auth/login', 'POST', data);
      if (!response.token) throw Error('Missing access token.');
      token = response.token;
      byId('account').textContent = 'Sign out';
      dialog.close();
      next();
    });
  };
  form.querySelector('input').focus();
}

function film(item, saved) {
  const card = element('article', '', results, 'film');
  card.style.setProperty('--hue', (item.id * 137) % 360);
  element('small', [item.genre, item.releaseYear].filter(Boolean).join(' · '), card);
  element('h2', item.title, card);
  element('p', item.description, card);
  button(card, 'View details', () => {
    openPanel(item.title);
    element('p', [item.genre, item.releaseYear, item.rating != null ? '★ ' + item.rating : ''].filter(Boolean).join(' · '), panel);
    element('p', item.description, panel);
    if (saved) return;
    const save = () => submit(async () => {
      await api('user/favorites', 'POST', {contentId: item.id});
      dialog.close();
      show('saved');
    });
    button(panel, 'Add to favorites', () => token ? save() : login(() => {
      openPanel(item.title);
      button(panel, 'Add to favorites', save, 'primary');
    }), 'primary');
  });
}

function membership(records) {
  const current = records.find(record => record.status === 'ACTIVE');
  statusLine.textContent = current ? 'Current plan · ' + current.tier : 'No active subscription';
  function confirmChange(tier) {
    openPanel(tier ? 'Select ' + tier + '?' : 'Cancel membership?');
    element('p', 'This change takes effect immediately.', panel);
    button(panel, 'Confirm', () => submit(async () => {
      if (tier) await api('subscriptions', 'POST', {tier});
      else await api('subscriptions', 'DELETE');
      dialog.close();
      show('plans');
    }), 'primary');
  }
  for (const tier of ['BASIC', 'STANDARD', 'PREMIUM']) {
    const card = element('article', '', results);
    const active = current?.tier === tier;
    element('small', active ? 'ACTIVE' : 'PLAN', card);
    element('h2', tier[0] + tier.slice(1).toLowerCase(), card);
    button(card, active ? 'Cancel membership' : 'Select plan', () => confirmChange(active ? null : tier));
  }
}

async function show(view, page = 0, query = '') {
  if (view !== 'browse' && !token) return login(() => show(view));
  const request = ++revision;
  for (const key in views) byId(key).toggleAttribute('aria-current', key === view);
  byId('heading').textContent = views[view];
  search.hidden = view !== 'browse';
  search.querySelector('input').value = query;
  results.replaceChildren();
  pages.replaceChildren();
  statusLine.textContent = 'Loading…';
  try {
    const path = view === 'plans' ? 'subscriptions'
      : view === 'saved' ? 'user/favorites'
      : query ? 'content/search?keyword=' + encodeURIComponent(query)
      : 'content?size=12&page=' + page;
    const data = await api(path);
    if (request !== revision) return;
    if (view === 'plans') return membership(data);
    const items = view === 'saved' ? data.map(row => row.content) : query ? data : data.content;
    statusLine.textContent = items.length ? (query ? 'Results for “' + query + '”' : 'Film collection')
      : view === 'saved' ? 'Open a film to add your first favorite.' : 'No films found.';
    items.forEach(item => film(item, view === 'saved'));
    if (query) button(pages, 'Clear search', () => show('browse'));
    const count = data.totalPages ?? data.page?.totalPages;
    if (count > 1) {
      button(pages, 'Previous', () => show(view, page - 1)).disabled = page === 0;
      element('span', (page + 1) + ' / ' + count, pages);
      button(pages, 'Next', () => show(view, page + 1)).disabled = page + 1 >= count;
    }
  } catch (error) {
    if (request !== revision) return;
    statusLine.textContent = error.message;
    button(pages, 'Retry', () => show(view, page, query));
  }
}

for (const key in views) byId(key).onclick = () => show(key);
byId('account').onclick = () => {
  if (!token) return login(() => show('browse'));
  token = '';
  byId('account').textContent = 'Sign in';
  show('browse');
};
search.onsubmit = event => {
  event.preventDefault();
  show('browse', 0, search.querySelector('input').value.trim());
};
show('browse');
