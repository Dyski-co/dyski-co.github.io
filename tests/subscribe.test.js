/* Mailing list sign up forms (moved from Mailchimp to Kit, Dec 2026).
   Run from the repo folder: NODE_PATH=<folder with jsdom> node --test tests/*.test.js
   The same file runs in dyski-co-source and soundmaps-source. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
let JSDOM = null;
try { ({ JSDOM } = require('jsdom')); } catch (e) { /* jsdom not installed (the GitHub deploy check): the page tests are skipped, the file checks still run */ }

const ROOT = path.join(__dirname, '..');
const KIT = 'https://app.kit.com/forms/10312635/subscriptions';
const JS = fs.readFileSync(path.join(ROOT, 'dyski.js'), 'utf8');

function siteFiles(dir = ROOT, out = []) {
  for (const n of fs.readdirSync(dir)) {
    if (['.git', 'node_modules', 'tests', 'images', 'media', 'fonts', 'scores', 'data', 'share'].includes(n)) continue;
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) siteFiles(p, out);
    else if (/\.(html|js|md|txt|xml|json|gs|yml)$/.test(n)) out.push(p);
  }
  return out;
}
/* every sign up form in the site, as html */
function subscribeForms() {
  const forms = [];
  for (const f of siteFiles().filter(p => p.endsWith('.html'))) {
    const html = fs.readFileSync(f, 'utf8');
    for (const m of html.matchAll(/<form\b[^>]*data-kind="subscribe"[\s\S]*?<\/form>/g)) forms.push({ file: path.relative(ROOT, f), html: m[0] });
  }
  return forms;
}
function page(formHtml, reply) {
  const dom = new JSDOM('<!doctype html><body>' + formHtml.replace(/\{\{[^}]*\}\}/g, '') + '</body>', { runScripts: 'outside-only', url: 'https://dyski.co/Subscribe' });
  const w = dom.window;
  w.fetches = [];
  const body = reply || { status: 'success' };
  w.fetch = (url, o) => { w.fetches.push({ url: String(url), o: o || {} }); return Promise.resolve({ ok: true, json: () => Promise.resolve(body) }); };
  w.matchMedia = () => ({ matches: true });
  w.HTMLFormElement.prototype.submit = function () { w.fetches.push({ url: this.action, o: { method: 'native form post' } }); };
  w.eval(JS);
  return w;
}
function submit(w, email, hp) {
  const f = w.document.querySelector('form[data-kind=subscribe]');
  f.querySelector('[name=EMAIL]').value = email;
  const trap = f.querySelector('.hp input'); if (trap && hp) trap.value = hp;
  f.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
  return f;
}

test('the site has sign up forms to test', () => {
  assert.ok(subscribeForms().length >= 1);
});

for (const { file, html } of subscribeForms()) {
  test('sign up form in ' + file + ' sends the email to Kit and thanks the person', { skip: !JSDOM && 'jsdom not installed' }, () => {
    const w = page(html);
    const f = submit(w, 'test@example.com');
    const kit = w.fetches.filter(x => x.url === KIT);
    assert.equal(kit.length, 1, 'one call to Kit');
    assert.equal(String(kit[0].o.method).toUpperCase(), 'POST');
    assert.equal(new w.URLSearchParams(String(kit[0].o.body)).get('email_address'), 'test@example.com');
    assert.equal(w.fetches.length, 1, 'nothing else is sent, no new tab');
    const done = f.querySelector('.done');
    assert.ok(done && !done.hidden && /Thank you/.test(done.textContent));
    assert.doesNotMatch(done.textContent, /confirm/i, 'no confirmation email is sent, so the message must not ask for one');
  });
  test('sign up form in ' + file + ' sends nothing when the spam trap is filled', { skip: !JSDOM && 'jsdom not installed' }, () => {
    const w = page(html);
    submit(w, 'bot@example.com', 'spam');
    assert.equal(w.fetches.length, 0);
  });
  test('sign up form in ' + file + ' gives a link to Kit\'s check when Kit holds the sign up back', { skip: !JSDOM && 'jsdom not installed' }, async () => {
    const w = page(html, { status: 'quarantined', url: 'https://app.kit.com/forms/guards/abc' });
    const f = submit(w, 'test@example.com');
    await new Promise(r => setTimeout(r, 20));
    const a = f.querySelector('.done a');
    assert.ok(a, 'a link is shown');
    assert.equal(a.href, 'https://app.kit.com/forms/guards/abc');
    assert.equal(a.target, '_blank');
  });
  test('sign up form in ' + file + ' has no Kit branding', () => {
    assert.doesNotMatch(html, /built with kit|convertkit|ck\.5\.js|formkit/i);
  });
}

test('no Mailchimp left anywhere in the site', () => {
  const left = siteFiles().filter(p => /mailchimp|list-manage\.com|eepurl\.com|mc-embedded/i.test(fs.readFileSync(p, 'utf8')));
  assert.deepEqual(left.map(p => path.relative(ROOT, p)), []);
});
