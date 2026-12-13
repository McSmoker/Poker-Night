// Small DOM helpers shared by the game screens.

export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text != null) e.textContent = text;
	return e;
}

export const fmt = (n) => Number(n).toLocaleString('en-US');

const RANK_WORDS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king', 'ace'];
const SUIT_WORDS = ['clubs', 'diamonds', 'hearts', 'spades'];

// Only cards that weren't on screen before get the deal animation. Call startCards() before a
// render and endCards() after it. `key` identifies the card's place (seat, hand, position).
let seenCards = new Set();
let nowCards = new Set();
export function startCards() {
	nowCards = new Set();
}
export function endCards() {
	seenCards = nowCards;
}
export function cardEl(c, key, opts = {}) {
	const id = key + ':' + c;
	nowCards.add(id);
	const fresh = !seenCards.has(id);
	let d;
	// Pixel cards from img/cards.png: a column per rank (2 … A), a row per suit, the back on row 4.
	if (c == null) {
		d = el('div', 'card back');
		d.style.setProperty('--cx', 0);
		d.style.setProperty('--cy', 4);
		d.setAttribute('aria-label', 'face-down card');
	} else {
		const suit = c & 3;
		d = el('div', `card ${suit === 1 || suit === 2 ? 'red' : 'black'}`);
		d.style.setProperty('--cx', c >> 2);
		d.style.setProperty('--cy', suit);
		d.setAttribute('aria-label', `${RANK_WORDS[c >> 2]} of ${SUIT_WORDS[suit]}`);
	}
	d.setAttribute('role', 'img');
	if (opts.hi) d.classList.add('hi');
	if (fresh) {
		d.classList.add('fresh');
		if (opts.delay) d.style.animationDelay = opts.delay + 's';
	}
	return d;
}

export function toggle(label, on, change) {
	const l = el('label', 'toggle');
	const box = el('input');
	box.type = 'checkbox';
	box.checked = on;
	box.addEventListener('change', () => change(box.checked));
	l.append(box, el('span', '', label));
	return l;
}

let toastHandle = null;
export function toast(text, ms = 3500) {
	const t = $('toast');
	t.textContent = text;
	t.hidden = false;
	clearTimeout(toastHandle);
	toastHandle = setTimeout(() => (t.hidden = true), ms);
}

// Seats in order starting with `you`, so you sit at the bottom.
export function seatOrder(seats, you) {
	const n = seats.length;
	const order = [];
	for (let k = 0; k < n; k++) {
		const i = (((you + k) % n) + n) % n;
		if (seats[i]) order.push(i);
	}
	return order;
}

// ---------- chips ----------

// Chip colours by value, biggest first.
const DENOMS = [[1000, 'k'], [500, 'p'], [100, 'b'], [25, 'g'], [5, 'r'], [1, 'w']];
const MAX_PER_COL = 10;
const MAX_COLS = 5;
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function breakdown(amount) {
	let left = Math.max(0, Math.floor(amount));
	const out = [];
	for (const [d, c] of DENOMS) {
		const n = Math.floor(left / d);
		left -= n * d;
		if (n) out.push([d, c, n]);
	}
	return out.slice(0, MAX_COLS);
}

// What each named stack showed last time, so only the chips that were added drop in.
const shownChips = new Map();

// Fills `box` with columns of chips worth `amount`. `key` names the stack across redraws
// (the pot, a seat's bet); new chips drop in. Without a key nothing animates.
export function setChips(box, amount, key) {
	const old = (key && shownChips.get(key)) || {};
	if (key && old.amount === amount && box.childElementCount) return;
	const counts = { amount };
	box.replaceChildren();
	box.classList.add('chips');
	for (const [d, c, n] of breakdown(amount)) {
		const col = el('span', 'col');
		col.title = `${n} × ${fmt(d)}`;
		const shown = Math.min(n, MAX_PER_COL);
		const before = key ? (old[d] ?? (old.amount == null ? shown : 0)) : shown;
		counts[d] = shown;
		for (let k = 0; k < shown; k++) {
			const chip = el('i', 'chip c-' + c);
			if (k >= before && !reduceMotion()) {
				chip.classList.add('drop');
				chip.style.animationDelay = (k - before) * 45 + 'ms';
			}
			col.append(chip);
		}
		box.append(col);
	}
	if (key) shownChips.set(key, counts);
}

// Forget what the stacks whose key starts with `prefix` showed. With `empty`, they count as
// having been empty, so their next chips drop in (a new hand); without, nothing animates
// until they change again (a table just opened).
export function forgetChips(prefix, empty = false) {
	for (const k of [...shownChips.keys()]) if (k.startsWith(prefix)) shownChips.delete(k);
	if (empty) shownChips.set(prefix, { amount: 0 });
}

// A copy of a chip stack slides from one point to another inside `box` and disappears.
// Points are in pixels from the box's top left corner.
export function flyChips(box, amount, from, to, { delay = 0, duration = 650 } = {}) {
	if (!amount || reduceMotion()) return;
	const g = el('div', 'chips ghost');
	setChips(g, amount);
	g.style.left = from.x + 'px';
	g.style.top = from.y + 'px';
	box.append(g);
	const a = g.animate(
		[{ transform: 'translate(-50%, -50%)' }, { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px))`, opacity: 0.85 }],
		{ duration, delay, easing: 'cubic-bezier(.5, 0, .3, 1)', fill: 'both' },
	);
	a.onfinish = () => g.remove();
}

// The centre of element `e` in pixels from the top left corner of `box`.
export function centerIn(box, e) {
	const b = box.getBoundingClientRect();
	const r = e.getBoundingClientRect();
	const z = box.currentCSSZoom || 1; // rects are in screen pixels; positions inside a zoomed box aren't
	return { x: (r.left + r.width / 2 - b.left) / z, y: (r.top + r.height / 2 - b.top) / z };
}

// Zoom the whole UI with the window so the page never needs a scroll bar: as big as the window's
// width and height allow (up to 2×), then smaller still if the screen showing is taller than the window.
const fitters = [];
// Things that size themselves to the window (the floor) register here, to run on every zoom change.
export function onFit(fn) {
	fitters.push(fn);
}
let fitting = false;
export function fitUI() {
	if (fitting) return;
	fitting = true;
	const root = document.documentElement;
	const base = Math.min(2, Math.max(1, Math.min(innerWidth / 1250, innerHeight / 850)));
	const main = [document.getElementById('game'), document.getElementById('lobby')].find((m) => m && !m.hidden);
	let k = base;
	for (let i = 0; i < 4; i++) {
		root.style.setProperty('--ui', k.toFixed(3));
		for (const f of fitters) f();
		if (!main) break;
		const r = main.getBoundingClientRect();
		const need = r.bottom + scrollY + 4;
		if (need <= innerHeight + 1) break;
		const next = Math.max(0.55, k * (innerHeight / need) * 0.99);
		if (next >= k - 0.005) break;
		k = next;
	}
	fitting = false;
	fitBank();
	fitBank(document.getElementById('bar-dlg'));
}
// The Bank window (or another window, like the bar): zoomed with the UI, smaller if its contents
// would overflow the screen.
export function fitBank(d = document.getElementById('bank-dlg')) {
	if (!d || !d.open) return;
	const inner = d.firstElementChild;
	let z = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
	for (let i = 0; i < 4; i++) {
		inner.style.zoom = z;
		const over = d.scrollHeight / d.clientHeight;
		if (over <= 1.002) break;
		z = Math.max(0.5, (z / over) * 0.99);
	}
}
let queued = false;
// Re-fit after the next layout (call after anything that may change the page's height).
export function refit() {
	if (queued) return;
	queued = true;
	requestAnimationFrame(() => {
		queued = false;
		fitUI();
	});
}
fitUI();
addEventListener('resize', fitUI);
