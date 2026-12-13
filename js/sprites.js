// Pixel sprites: the coworkers you play as, the interns the bots play as, and the cat.
// The sheets are made by tools/sprites.py. One ticker moves every animated sprite on the page,
// and remembers when each one started by its key, so a redraw doesn't restart a clip.
import { INTERNS, LOOKS } from './art-data.js';

export const LOOK_NAMES = { berry: 'Berry', biscuit: 'Biscuit', jazz: 'Jazz', kuma: 'Kuma', mochi: 'Mochi', plum: 'Plum', pops: 'Pops', ribbit: 'Ribbit' };
export { INTERNS, LOOKS };

// Row in the sheet and number of frames. Keep in step with MOVES in tools/sprites.py.
const ANIMS = { still: [0, 1], cheer: [1, 9], drink: [2, 9], help: [3, 9], nap: [4, 9], type: [5, 10], walk: [6, 8], roll: [7, 9], lose: [8, 9] };
// How a clip plays: over and over, once and then back to standing, or once and hold the last frame.
const PLAY = { cheer: 'twice', roll: 'once', lose: 'hold' };
const FRAME_MS = 110;
const CAT = { sit: [0, 10], sleep: [1, 9], walk: [2, 6] };

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const lookFor = (name) => LOOKS[hash(name) % LOOKS.length];
export const internFor = (name) => {
	const n = String(name).replace(/^Bot /, '').toLowerCase();
	return INTERNS.includes(n) ? n : INTERNS[hash(n) % INTERNS.length];
};

const started = new Map(); // key -> { anim, t0 }
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function span(cls) {
	const e = document.createElement('span');
	e.className = cls;
	e.setAttribute('aria-hidden', 'true');
	return e;
}

// A coworker sprite. `key` names this sprite across redraws (say 'seat3'); a new anim restarts it.
// `play` overrides how the clip plays ('loop', 'once', 'twice' or 'hold').
export function person(look, anim = 'still', key = null, play = null) {
	const e = span('spr person');
	const [row, n] = ANIMS[anim] || ANIMS.still;
	// Set here rather than through a CSS variable: a url() in a variable resolves against the stylesheet.
	e.style.backgroundImage = `url(img/people/${LOOKS.includes(look) ? look : LOOKS[0]}.png)`;
	e.style.setProperty('--r', row);
	e.style.setProperty('--c', 0);
	if (n > 1) {
		e.dataset.n = n;
		e.dataset.play = play || PLAY[anim] || 'loop';
		const k = key || 'anon:' + Math.random();
		const s = started.get(k);
		if (!s || s.anim !== anim) started.set(k, { anim, t0: performance.now() });
		e.dataset.key = k;
		frame(e, performance.now());
	}
	return e;
}

// An intern (bots): one still frame, kept alive with a bob. `mood` swaps the bob for a hop or a nap.
export function intern(name, mood = '') {
	const e = span('spr intern' + (mood ? ' ' + mood : ''));
	const k = Math.max(0, INTERNS.indexOf(name));
	e.style.setProperty('--c', k % 8);
	e.style.setProperty('--r', Math.floor(k / 8));
	return e;
}

export function cat(anim = 'sit', key = 'cat') {
	const e = span('spr cat');
	const [row, n] = CAT[anim];
	e.style.setProperty('--r', row);
	e.style.setProperty('--c', 0);
	e.dataset.n = n;
	e.dataset.play = 'loop';
	const s = started.get(key);
	if (!s || s.anim !== anim) started.set(key, { anim, t0: performance.now() });
	e.dataset.key = key;
	return e;
}

// The moods an intern shows in place of a coworker's move.
const MOODS = { cheer: 'hop', nap: 'zz', lose: 'droop', help: 'wave', type: 'think' };

// The sprite for player `p` doing `anim`: their coworker, or an intern for a bot.
export function avatar(p, anim, key) {
	if (!p) return span('spr');
	if (p.bot) return intern(p.look || internFor(p.name), MOODS[anim] || '');
	return person(p.look || lookFor(p.name), anim, key);
}

function frame(e, now) {
	const s = started.get(e.dataset.key);
	if (!s) return;
	const n = Number(e.dataset.n);
	const play = e.dataset.play;
	let f = Math.floor((now - s.t0) / FRAME_MS);
	if (reduce()) f = play === 'hold' ? n - 1 : 0;
	else if (play === 'loop') f %= n;
	else if (play === 'hold') f = Math.min(f, n - 1);
	else if (play === 'once') f = f < n ? f : 0;
	else if (play === 'twice') f = f < 2 * n ? f % n : 0;
	e.style.setProperty('--c', f);
}

setInterval(() => {
	const now = performance.now();
	for (const e of document.querySelectorAll('.spr[data-key]')) frame(e, now);
}, FRAME_MS / 2);
