import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { L, t } from '../i18n.js';
import { h } from '../dom.js';
import * as store from '../storage.js';

const { main } = await boot('progress', { titleKey: 'nav.progress' });
const { levels } = await getJSON('data/levels.json');
const s = store.get();
const ready = levels.filter((l) => l.status === 'ready');
const totalLessons = ready.reduce((n, l) => n + l.lessons.length, 0);
const doneLessons = Object.values(s.lessons).filter((x) => x.done).length;
const exDone = Object.values(s.exercises).filter((e) => e.ok).length;

const stat = (n, label) => h('div', { class: 'stat' }, h('b', null, n), h('span', null, label));
main.append(
  h('h1', null, t('nav.progress')),
  h('div', { class: 'stats' },
    stat(doneLessons + '/' + totalLessons, t('progress.lessons')),
    stat(exDone, t('progress.exercises')),
    stat(store.streak(), t('progress.streak'))),
  h('h2', null, t('progress.levels')));
for (const lvl of levels) {
  const n = lvl.lessons.filter((id) => store.lessonDone('l' + lvl.id + '/' + id)).length;
  const pct = lvl.lessons.length ? Math.round((100 * n) / lvl.lessons.length) : 0;
  const q = s.quizzes[lvl.id];
  main.append(h('div', { class: 'prog-row' },
    h('a', { href: url('level.html') + '?l=' + lvl.id }, lvl.id + '. ' + L(lvl.title)),
    lvl.status === 'ready'
      ? h('div', { class: 'bar' }, h('i', { style: 'width:' + pct + '%' }))
      : h('span', { class: 'badge' }, t('hub.soon')),
    lvl.status === 'ready' && h('small', null, n + '/' + lvl.lessons.length + (q ? ' · ' + t('progress.quiz', { s: q.best, n: q.total }) + (q.passed ? ' ✓' : '') : ''))));
}
main.append(h('h2', null, t('progress.weak')));
const tags = Object.entries(s.tags).filter(([, v]) => v.ok + v.ko > 0)
  .map(([k, v]) => ({ k, rate: v.ok / (v.ok + v.ko), v })).sort((a, b) => a.rate - b.rate);
if (!tags.length) main.append(h('p', { class: 'notice' }, t('progress.noData')));
else {
  main.append(h('p', null, t('progress.weakText')));
  main.append(h('div', { class: 'tag-list' }, tags.map(({ k, rate, v }) => h('div', { class: 'prog-row' },
    h('span', null, k.startsWith('puzzle:') ? t('puzzles.title') + ' · ' + t('themes.' + k.slice(7) + '.name') : (t('tags.' + k) === 'tags.' + k ? k : t('tags.' + k))),
    h('div', { class: 'bar' + (rate < 0.6 ? ' warn' : '') }, h('i', { style: 'width:' + Math.round(rate * 100) + '%' })),
    h('small', null, v.ok + '/' + (v.ok + v.ko))))));
}
