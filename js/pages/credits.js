import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { t } from '../i18n.js';
import { h } from '../dom.js';

const { main } = await boot('credits', { titleKey: 'nav.credits', glossary: false });
const { items } = await getJSON('data/credits.json');
main.append(
  h('h1', null, t('nav.credits')),
  h('p', null, t('credits.intro')),
  h('div', { class: 'credit-list' }, items.map((c) => h('article', { class: 'credit' },
    h('h2', null, c.name, ' ', h('small', null, c.version || '')),
    h('p', null, t('credits.item.' + c.id)),
    h('p', { class: 'meta' }, h('strong', null, t('credits.license') + ' '), c.license, ' · ', t('credits.author') + ' ' + c.author),
    h('p', { class: 'meta' }, h('a', { href: c.url, rel: 'noopener' }, c.url), c.file ? [' · ', h('a', { href: url(c.file) }, t('credits.text'))] : null)))),
  h('h2', null, t('credits.project')),
  h('p', null, t('credits.projectText')),
  h('p', null, h('a', { href: url('LICENSE') }, t('credits.fullLicense'))));
