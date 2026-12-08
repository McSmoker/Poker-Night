// Small DOM helpers shared by the game screens.
import { RANKS, cardName } from './poker.js';

export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text != null) e.textContent = text;
	return e;
}

export const fmt = (n) => Number(n).toLocaleString('en-US');

const SUIT = ['♣', '♦', '♥', '♠'];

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
	if (c == null) d = el('div', 'card back');
	else {
		const rank = RANKS[c >> 2];
		const suit = c & 3;
		d = el('div', `card ${suit === 1 || suit === 2 ? 'red' : 'black'}`);
		d.append(el('span', 'r', rank === 'T' ? '10' : rank), el('span', 's', SUIT[suit]));
		d.setAttribute('aria-label', cardName(c));
	}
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
