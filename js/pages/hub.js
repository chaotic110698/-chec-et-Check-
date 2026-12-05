import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { L, t } from '../i18n.js';
import { h } from '../dom.js';
import * as store from '../storage.js';

const { main } = await boot('index', {});
const { levels } = await getJSON('data/levels.json');

const done = (lvl) => lvl.lessons.filter((id) => store.lessonDone('l' + lvl.id + '/' + id)).length;
const first = levels.find((l) => l.status === 'ready' && store.isUnlocked(l.id) && done(l) < l.lessons.length);
let nextLink = null;
if (first) {
  const nextId = first.lessons.find((id) => !store.lessonDone('l' + first.id + '/' + id));
  nextLink = url('lesson.html') + '?l=' + first.id + '&id=' + nextId;
}
const st = store.streak();
main.append(
  h('section', { class: 'hero' },
    h('h1', null, t('hub.title')),
    h('p', { class: 'lead' }, t('hub.lead')),
    h('div', { class: 'row' },
      nextLink && h('a', { class: 'btn primary', href: nextLink }, done(first) ? t('hub.continue') : t('hub.start')),
      h('a', { class: 'btn', href: url('puzzles.html') }, t('hub.puzzles')),
      h('a', { class: 'btn', href: url('play.html') }, t('hub.play')),
      h('a', { class: 'btn', href: url('repertoire.html') }, t('hub.repertoire')),
      h('a', { class: 'btn', href: url('games.html') }, t('hub.games')),
      h('a', { class: 'btn', href: url('lexicon.html') }, t('nav.lexicon'))),
    st > 0 && h('p', { class: 'streak' }, t('hub.streak', { n: st }))),
  h('h2', null, t('hub.path')),
  h('div', { class: 'cards' }, levels.map((lvl) => {
    const unlocked = store.isUnlocked(lvl.id);
    const ready = lvl.status === 'ready';
    const n = done(lvl);
    const pct = lvl.lessons.length ? Math.round((100 * n) / lvl.lessons.length) : 0;
    return h('a', { class: 'card level' + (ready ? '' : ' soon') + (unlocked ? '' : ' locked'), href: url('level.html') + '?l=' + lvl.id },
      h('div', { class: 'lvl-num' }, lvl.id),
      h('div', { class: 'lvl-body' },
        h('h3', null, L(lvl.title)),
        h('p', { class: 'elo' }, t('hub.elo', { from: lvl.elo[0], to: lvl.elo[1] })),
        h('p', null, L(lvl.desc)),
        ready
          ? h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: 'width:' + pct + '%' }))
          : h('span', { class: 'badge' }, t('hub.soon')),
        ready && !unlocked && h('span', { class: 'badge' }, '🔒 ' + t('hub.locked'))));
  })));
