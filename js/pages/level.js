import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { L, t } from '../i18n.js';
import { h } from '../dom.js';
import * as store from '../storage.js';

const { main } = await boot('index', { titleKey: 'nav.home' });
const { levels } = await getJSON('data/levels.json');
const id = +new URLSearchParams(location.search).get('l') || 1;
const lvl = levels.find((l) => l.id === id);
if (!lvl) { main.append(h('p', null, t('common.notFound'))); } else {
  const unlocked = store.isUnlocked(lvl.id);
  main.append(
    h('a', { class: 'back', href: url('index.html') }, '← ' + t('common.back')),
    h('h1', null, t('level.heading', { n: lvl.id }) + ' — ' + L(lvl.title)),
    h('p', { class: 'elo' }, t('hub.elo', { from: lvl.elo[0], to: lvl.elo[1] })),
    h('p', null, L(lvl.desc)));
  if (lvl.status !== 'ready') {
    main.append(h('p', { class: 'notice' }, t('level.soon')));
  } else if (!unlocked) {
    main.append(h('p', { class: 'notice' }, t('level.locked', { n: lvl.id - 1 })),
      h('button', { class: 'btn', type: 'button', onclick: () => { store.unlock(lvl.id); location.reload(); } }, t('level.unlock')));
  } else {
    const metas = await Promise.all(lvl.lessons.map((l) => getJSON('data/level' + lvl.id + '/' + l + '.json')));
    main.append(h('ol', { class: 'lesson-list' }, lvl.lessons.map((lid, i) => {
      const rec = store.get().lessons['l' + lvl.id + '/' + lid];
      return h('li', null, h('a', { href: url('lesson.html') + '?l=' + lvl.id + '&id=' + lid },
        h('span', { class: 'check', 'aria-hidden': 'true' }, rec ? '✓' : i + 1),
        h('span', { class: 'ltitle' }, L(metas[i].title)),
        rec && h('span', { class: 'score' }, rec.score + '/' + rec.total),
        rec && h('span', { class: 'sr-only' }, t('level.done'))));
    })));
    const q = store.get().quizzes[lvl.id];
    main.append(h('h2', null, t('level.quiz')), h('p', null, t('level.quizText')),
      q ? h('p', { class: 'notice' }, t('level.quizBest', { s: q.best, n: q.total }) + (q.passed ? ' ✓' : '')) : '',
      h('a', { class: 'btn primary', href: url('lesson.html') + '?l=' + lvl.id + '&id=quiz' }, t('level.startQuiz')));
  }
}
