import { boot } from '../app.js';
import { getJSON, url } from '../paths.js';
import { L, t } from '../i18n.js';
import { h, md } from '../dom.js';
import { Board, positionOf } from '../board.js';
import { linkTerms } from '../glossary.js';
import { ExerciseRunner } from '../exercise.js';
import * as store from '../storage.js';

const { main } = await boot('index', { titleKey: 'nav.home' });
const q = new URLSearchParams(location.search);
const lvlId = +q.get('l') || 1;
const id = q.get('id');
const { levels } = await getJSON('data/levels.json');
const lvl = levels.find((l) => l.id === lvlId);

let data = null;
try { data = await getJSON('data/level' + lvlId + '/' + id + '.json'); } catch (e) { /* handled below */ }
if (!data || !lvl) {
  main.append(h('p', null, t('common.notFound')), h('a', { href: url('index.html') }, t('common.back')));
} else if (!store.isUnlocked(lvlId)) {
  location.replace(url('level.html') + '?l=' + lvlId);
} else {
  const isQuiz = id === 'quiz';
  const key = 'l' + lvlId + '/' + id;
  main.append(
    h('a', { class: 'back', href: url('level.html') + '?l=' + lvlId }, '← ' + L(lvl.title)),
    h('h1', null, L(data.title)));
  const pos = lvl.lessons.indexOf(id);
  if (pos >= 0) {
    const lk = (i, key) => (lvl.lessons[i] ? h('a', { class: 'btn small', href: url('lesson.html') + '?l=' + lvlId + '&id=' + lvl.lessons[i] }, t(key)) : null);
    main.append(h('nav', { class: 'lesson-nav', 'aria-label': t('lesson.position', { i: pos + 1, n: lvl.lessons.length }) },
      lk(pos - 1, 'lesson.prevShort'), h('span', { class: 'muted' }, t('lesson.position', { i: pos + 1, n: lvl.lessons.length })), lk(pos + 1, 'lesson.nextShort')));
  }
  const boards = [];
  if (!isQuiz) {
    for (const sec of data.sections) {
      const s = h('section', { class: 'lesson-section' });
      if (sec.heading) s.append(h('h2', null, L(sec.heading)));
      const text = h('div', { class: 'prose' });
      text.innerHTML = md(L(sec.text));
      linkTerms(text);
      s.append(text);
      main.append(s);
      if (sec.board) {
        const b = sec.board;
        const fig = h('figure', { class: 'fig' });
        const host = h('div', { class: 'fig-board' });
        fig.append(host);
        s.append(fig);
        const board = new Board(host, {
          fen: positionOf(b).fen, orientation: b.orientation || 'white', mode: b.sandbox ? 'sandbox' : 'view',
          sandbox: b.sandbox, arrows: b.arrows || [], circles: b.circles || [],
        });
        boards.push(board);
        if (b.sandbox) fig.append(h('button', { class: 'btn small', type: 'button', onclick: () => board.reset() }, t('lesson.reset')));
        if (b.caption) { const c = h('figcaption'); c.innerHTML = md(L(b.caption)); linkTerms(c); fig.append(c); }
      }
    }
    main.append(h('h2', { id: 'exercises' }, t('lesson.practice')));
  } else {
    const intro = h('div', { class: 'prose' }); intro.innerHTML = md(L(data.intro)); main.append(intro);
  }
  const box = h('section', { class: 'exercises' });
  main.append(box);
  new ExerciseRunner(box, {
    lessonId: key, exercises: data.exercises, strict: isQuiz,
    onDone: ({ score, total }) => {
      box.replaceChildren();
      if (isQuiz) {
        const passed = score / total >= (data.pass || 0.7);
        store.finishQuiz(lvlId, score, total, passed);
        const next = levels.find((l) => l.id === lvlId + 1);
        box.append(
          h('h2', null, passed ? t('quiz.passed') : t('quiz.failed')),
          h('p', { class: 'big' }, t('quiz.score', { s: score, n: total })),
          h('p', null, passed ? t('quiz.passedText', { n: lvlId + 1 }) : t('quiz.failedText', { pct: Math.round((data.pass || 0.7) * 100) })),
          h('div', { class: 'row' },
            h('a', { class: 'btn', href: url('level.html') + '?l=' + lvlId }, t('common.back')),
            !passed && h('a', { class: 'btn primary', href: location.href }, t('quiz.retry')),
            passed && next && h('a', { class: 'btn primary', href: url('level.html') + '?l=' + next.id }, t('quiz.nextLevel'))));
      } else {
        store.finishLesson(key, score, total);
        const idx = lvl.lessons.indexOf(id);
        const nextId = lvl.lessons[idx + 1];
        box.append(
          h('h2', null, t('lesson.complete')),
          h('p', { class: 'big' }, t('lesson.score', { s: score, n: total })),
          h('div', { class: 'row' },
            h('a', { class: 'btn', href: url('level.html') + '?l=' + lvlId }, t('lesson.backToLevel')),
            nextId
              ? h('a', { class: 'btn primary', href: url('lesson.html') + '?l=' + lvlId + '&id=' + nextId }, t('lesson.next'))
              : h('a', { class: 'btn primary', href: url('lesson.html') + '?l=' + lvlId + '&id=quiz' }, t('level.startQuiz'))));
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
}
