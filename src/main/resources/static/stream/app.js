'use strict';

const byId = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const panel = byId('body');
const search = byId('search');
const results = byId('results');
const pages = byId('pages');
const statusLine = byId('status');
const views = {browse: 'Discover films', saved: 'Your favorites', watched: 'Watch history', admin: 'Admin dashboard', plans: 'Membership'};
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
  const body = await response.text();
  return body ? JSON.parse(body) : null;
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
      byId('admin').hidden = response.role !== 'ROLE_ADMIN';
      byId('account').textContent = 'Sign out';
      dialog.close();
      next();
    });
  };
  form.querySelector('input').focus();
}

function dateLabel(date) {
  return date ? date.replace('T', ' ').slice(0, 16) : '';
}

function film(item, view, event) {
  const card = element('article', '', results, 'film');
  card.style.setProperty('--hue', (item.id * 137) % 360);
  element('small', [item.genre, item.releaseYear].filter(Boolean).join(' · '), card);
  element('h2', item.title, card);
  if (event) element('strong', event.watchedMinutes + ' min · ' + dateLabel(event.watchedAt), card);
  element('p', item.description, card);
  const actions = element('div', '', card, 'actions');
  button(actions, 'View details', () => details(item.id, view));
  if (view === 'admin') {
    button(actions, 'Edit', () => editor(item));
    button(actions, 'Delete', () => {
      openPanel('Delete ' + item.title + '?');
      element('p', 'This permanently removes the film. Linked favorites or history may prevent deletion.', panel);
      button(panel, 'Delete film', () => submit(async () => {
        await api('content/' + item.id, 'DELETE');
        dialog.close();
        refresh(true);
      }), 'primary');
    });
  }
}

let detailRequest = 0;
async function details(id, view) {
  const request = ++detailRequest;
  openPanel('Loading details…');
  try {
    const item = await api('content/' + id);
    if (request !== detailRequest || !dialog.open) return;
    openPanel(item.title);
    element('p', [item.genre, item.releaseYear, item.rating != null ? '★ ' + item.rating : ''].filter(Boolean).join(' · '), panel);
    element('p', item.description, panel);
    const actions = element('div', '', panel, 'actions');
    const withAccount = action => token ? action() : login(() => details(id, view));
    if (view !== 'saved') {
      button(actions, 'Add to favorites', () => withAccount(() => submit(async () => {
        await api('user/favorites', 'POST', {contentId: id});
        dialog.close();
        show('saved');
      })), 'primary');
    }
    button(actions, 'Log watch time', () => withAccount(() => {
      openPanel('Log watch time · ' + item.title);
      const form = element('form', '', panel);
      const input = element('input', '', element('label', 'Minutes watched', form));
      Object.assign(input, {type:'number', min:1, max:2147483647, required:true});
      element('button', 'Save time', form, 'primary');
      input.focus();
      form.onsubmit = e => {
        e.preventDefault();
        const watchedMinutes = input.valueAsNumber;
        submit(async () => {
          await api('user/watch-history', 'POST', {contentId:id, watchedMinutes});
          dialog.close();
          show('watched');
        });
      };
    }));
  } catch (error) {
    if (request === detailRequest && dialog.open) {
      openPanel('Film unavailable');
      byId('error').textContent = error.message;
    }
  }
}

function editor(item = {}) {
  openPanel(item.id ? 'Edit film' : 'Add film');
  const form = element('form', '', panel);
  const fields = {title:'Title', genre:'Genre', description:'Description', releaseYear:'Release year', rating:'Rating'};
  for (const [name, label] of Object.entries(fields)) {
    const input = element('input', '', element('label', label, form));
    input.name = name;
    input.value = item[name] ?? '';
    if (name === 'title' || name === 'genre') {
      input.required = true;
      input.pattern = '.*\\S.*';
    }
    if (name === 'releaseYear' || name === 'rating') input.type = 'number';
    if (name === 'rating') input.step = 'any';
  }
  element('button', 'Save film', form, 'primary');
  form.onsubmit = e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    for (const name of ['releaseYear', 'rating']) data[name] = data[name] ? Number(data[name]) : null;
    submit(async () => {
      if (item.id) await api('content/' + item.id, 'PUT', data);
      else await api('content', 'POST', data);
      dialog.close();
      if (item.id) refresh();
      else show('admin');
    });
  };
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

const records = byId('records');
const stats = byId('stats');
const mode = byId('mode');
const sort = byId('sort');
const direction = byId('direction');
let currentView = 'browse';
let refresh;

function historyList(rows) {
  element('h2', 'Subscription history', records);
  if (!rows.length) element('p', 'No subscriptions yet.', records);
  for (const row of rows.sort((a,b) => b.id - a.id)) {
    const dates = [dateLabel(row.createdAt), dateLabel(row.canceledAt)].filter(Boolean);
    element('p', [row.tier, row.status, ...dates].join(' · '), records);
  }
}

function dashboard(data) {
  const labels = {users:'Users', contentItems:'Films', subscriptions:'Subscriptions', watchEvents:'Watch events'};
  for (const [key,label] of Object.entries(labels)) {
    const card = element('article', label, stats);
    element('strong', data[key], card);
  }
}

async function show(view, page = 0, query = '', field = mode.value) {
  if (view !== 'browse' && !token) return login(() => show(view));
  if (view === 'admin' && byId('admin').hidden) return;
  const request = ++revision;
  currentView = view;
  const catalog = view === 'browse' || view === 'admin';
  const order = sort.value;
  const dir = direction.value;
  refresh = (reset = false) => show(view, reset ? 0 : page, query, field);
  for (const key in views) byId(key).toggleAttribute('aria-current', key === view);
  byId('heading').textContent = views[view];
  search.hidden = !catalog;
  mode.value = field;
  search.querySelector('input').value = query;
  byId('toolbar').hidden = !catalog;
  byId('create').hidden = view !== 'admin';
  for (const area of [results, pages, records, stats]) area.replaceChildren();
  statusLine.textContent = 'Loading…';
  try {
    let path = 'content?size=12&page=' + page + '&sort=' + order + ',' + dir;
    if (query) {
      const prefix = field === 'genre' ? 'content/genre/' : 'content/search?keyword=';
      path = prefix + encodeURIComponent(query);
    }
    const paths = {plans:'subscriptions', saved:'user/favorites', watched:'user/watch-history'};
    const [data, totals] = await Promise.all([
      api(paths[view] || path), view === 'admin' ? api('admin/dashboard') : null
    ]);
    if (request !== revision) return;
    if (totals) dashboard(totals);
    if (view === 'plans') {
      membership(data);
      historyList(data);
      return;
    }
    if (!catalog) {
      statusLine.textContent = data.length ? data.length + ' records' :
        view === 'saved' ? 'Open a film to add your first favorite.' : 'Log watch time from a film to start your history.';
      data.forEach(row => film(row.content, view, view === 'watched' ? row : null));
      return;
    }
    const items = query ? data : data.content;
    if (query) {
      const compare = new Intl.Collator(undefined, {numeric:true, sensitivity:'base'});
      items.sort((a,b) => {
        const left = a[order], right = b[order];
        if (left == null || right == null) return Number(left == null) - Number(right == null);
        const diff = typeof left === 'number' ? left - right : compare.compare(left, right);
        return dir === 'asc' ? diff : -diff;
      });
      button(pages, 'Clear search', () => show(view));
    }
    statusLine.textContent = items.length ? (query ? 'Results for “' + query + '”' : 'Film collection') : 'No films found.';
    items.forEach(item => film(item, view));
    const count = data.totalPages ?? data.page?.totalPages;
    if (count > 1) {
      button(pages, 'Previous', () => show(view, page - 1)).disabled = page === 0;
      element('span', (page + 1) + ' / ' + count, pages);
      button(pages, 'Next', () => show(view, page + 1)).disabled = page + 1 >= count;
    }
  } catch (error) {
    if (request !== revision) return;
    statusLine.textContent = error.message;
    button(pages, 'Retry', () => refresh());
  }
}

for (const key in views) byId(key).onclick = () => show(key);
byId('account').onclick = () => {
  if (!token) return login(() => show('browse'));
  token = '';
  byId('account').textContent = 'Sign in';
  byId('admin').hidden = true;
  show('browse');
};
byId('create').onclick = () => editor();
sort.onchange = direction.onchange = () => refresh(true);
mode.onchange = () => {
  const input = search.querySelector('input');
  input.placeholder = mode.value === 'genre' ? 'Enter exact genre' : 'Search by title';
  input.setAttribute('aria-label', input.placeholder);
  input.value = '';
  input.focus();
};
search.onsubmit = event => {
  event.preventDefault();
  show(currentView, 0, search.querySelector('input').value.trim());
};
show('browse');
