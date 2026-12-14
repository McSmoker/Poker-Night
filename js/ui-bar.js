// The bar: a window on the floor that sells the Hustle cards and takes bounties (rules in js/bar.js).
import { $, el, fmt, fitBank } from './ui.js';

export const INFO = {
	peek: ['img/props/t-siren.png', '👁', 'During a Stud hand, see one face-down card of a player who is still in. They find out someone looked, not who. Once a hand.'],
	mull: ['img/props/t-hourglass.png', '↺', 'At Stud, on your turn on 3rd street, swap a face-down card for a new one. At Street Dice, roll a come-out craps again.'],
	sleeve: ['img/props/t-trophy.png', 'A', 'At Stud, on your turn, swap a face-down card for an ace. 1 in 5 the dealer notices: you fold, lose what you put in, and go to jail.'],
	loaded: ['img/chips-dice.png', '⚅', 'At Street Dice, as the shooter, your come-out is a sure 7 or 11. 1 in 5 a fader spots it: you pay them double and go to jail.'],
};

let send = null;
let view = null;
let bountyOn = null;
let bountyAmt = null;

export function openBar() {
	const d = $('bar-dlg');
	draw();
	if (!d.open) d.showModal();
	fitBank(d);
	return true;
}
const close = () => $('bar-dlg').open && $('bar-dlg').close();
$('close-bar').addEventListener('click', close);
$('bar-dlg').addEventListener('click', (e) => e.target === $('bar-dlg') && close());

export function renderBar(v, sendFn) {
	send = sendFn;
	view = v;
	if (v.at || v.ended) return close();
	const a = document.activeElement;
	const typing = a && $('bar-dlg').contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT');
	if ($('bar-dlg').open && !typing) draw(); // don't redraw under someone typing a bounty
}

function draw() {
	const v = view;
	if (!v || !v.cards) return;
	const cash = v.bank && v.bank.me ? v.bank.me.cash : 0;
	const held = Object.values(v.cards).reduce((a, n) => a + n, 0);
	const box = $('bar');
	const kids = [el('h2', 'bank-head', 'The Bar · Hustle cards')];
	kids.push(el('p', 'hint', `Paid in cash, never borrowed chips. The money leaves the game. Prices follow the highest stakes on the floor. You carry ${held} of ${v.carry} cards.`));
	for (const [kind, card] of Object.entries(v.bar)) {
		const c = el('div', 'bank-card');
		const h = el('h3', '', `${card.title} · 💵 ${fmt(card.price)}`);
		h.prepend(hustleCard(kind, ''));
		const have = v.cards[kind] || 0;
		const full = held >= v.carry;
		const b = el('button', full ? 'small' : 'primary', full ? `You carry ${v.carry} cards` : `Buy for ${fmt(card.price)}`);
		b.disabled = full || cash < card.price;
		b.addEventListener('click', () => send({ t: 'buy', card: kind }));
		c.append(h, el('p', 'hint', INFO[kind][2]), b);
		if (have) c.append(el('p', 'hint', `You carry ${have}.`));
		if (!full && cash < card.price) c.append(el('p', 'hint', `You have ${fmt(cash)} in cash.`));
		kids.push(c);
	}
	kids.push(bountyCard(v, cash));
	box.replaceChildren(...kids);
}

// Put cash on someone's head.
function bountyCard(v, cash) {
	const c = el('div', 'bank-card');
	c.append(el('h3', '', `🎯 Bounty · from 💵 ${fmt(v.bountyMin)}`));
	c.append(el('p', 'hint', "Whoever takes their last chip collects it. If nobody does by the end of the night, it comes back to you."));
	const others = v.players.map((p, i) => (p && i !== v.you ? i : -1)).filter((i) => i >= 0);
	if (!others.length) return c;
	if (bountyOn == null || !others.includes(bountyOn)) bountyOn = others[0];
	if (bountyAmt == null || bountyAmt < v.bountyMin) bountyAmt = v.bountyMin;
	const who = el('select', '');
	who.setAttribute('aria-label', 'Bounty on');
	for (const i of others) {
		const o = Object.assign(el('option', '', v.players[i].name + (v.players[i].bounty ? ` (🎯 ${fmt(v.players[i].bounty)})` : '')), { value: i, selected: i === bountyOn });
		who.append(o);
	}
	who.addEventListener('change', () => (bountyOn = Number(who.value)));
	const amt = Object.assign(el('input', ''), { type: 'number', min: v.bountyMin, step: 10, value: bountyAmt });
	amt.setAttribute('aria-label', 'Bounty amount');
	amt.addEventListener('input', () => (bountyAmt = Number(amt.value)));
	const go = el('button', 'primary', 'Put it up');
	go.disabled = cash < v.bountyMin;
	go.addEventListener('click', () => send({ t: 'bounty', on: bountyOn, amount: bountyAmt }));
	const row = el('div', 'bounty-row');
	row.append(who, amt, go);
	c.append(row);
	if (cash < v.bountyMin) c.append(el('p', 'hint', `You have ${fmt(cash)} in cash.`));
	return c;
}

// A little Hustle card: the picture the table shows under itself, and the bar shows on its menu.
export function hustleCard(kind, cls = '') {
	const c = el('span', `hcard hcard-${kind} ${cls}`.trim());
	c.append(el('b', '', INFO[kind][1]));
	return c;
}

// Your Hustle cards, laid out under the table. The ones you can play right now light up; click
// one to see what it does here.
let hustleOpen = null;
const HUSTLE_NAMES = { peek: 'Peek', mull: 'Mulligan', sleeve: 'Sleeve', loaded: 'Loaded' };
export function renderHustle(v, sendFn) {
	send = sendFn;
	view = v;
	let box = $('hustle');
	if (!box) {
		box = el('div', 'hustle');
		box.id = 'hustle';
		$('actions').after(box);
	}
	box.replaceChildren();
	if (v.watching) return;
	const cards = v.cards || {};
	const H = { ...(v.hustle || {}) };
	if (v.legal && v.legal.loaded) H.loaded = true;
	const row = el('div', 'hcards');
	for (const kind of Object.keys(HUSTLE_NAMES)) {
		for (let n = 0; n < (cards[kind] || 0); n++) {
			const live = n === 0 && !!H[kind];
			const c = el('button', `hslot${live ? ' live' : ''}${hustleOpen === kind && live ? ' open' : ''}`);
			c.append(hustleCard(kind), el('small', '', HUSTLE_NAMES[kind]));
			c.title = (v.bar && v.bar[kind] ? v.bar[kind].title + ': ' : '') + INFO[kind][2];
			c.disabled = !live;
			c.addEventListener('click', () => {
				if (kind === 'loaded') return send({ t: 'game', table: v.at, move: 'loaded' });
				hustleOpen = hustleOpen === kind ? null : kind;
				renderHustle(view, send);
			});
			row.append(c);
		}
	}
	if (!row.childElementCount) return;
	box.append(row);
	const open = hustleOpen && H[hustleOpen] ? hustleOpen : null;
	if (!open) return;
	const pick = el('div', 'hpick');
	const opt = (label, msg) => {
		const b = el('button', 'small', label);
		b.addEventListener('click', () => {
			hustleOpen = null;
			send({ table: v.at, ...msg });
		});
		pick.append(b);
	};
	if (open === 'peek') {
		pick.append(el('span', 'label', 'Peek at'));
		for (const j of H.peek) opt((v.players[j] ? v.players[j].name : 'Someone'), { t: 'peek', seat: j });
	} else if (open === 'mull') {
		pick.append(el('span', 'label', 'Mulligan: swap'));
		H.mull.forEach((k) => opt(`face-down card ${k + 1}`, { t: 'mulligan', card: k }));
	} else if (open === 'sleeve') {
		pick.append(el('span', 'label', 'Ace up the sleeve for'));
		H.sleeve.forEach((k) => opt(`face-down card ${k + 1}`, { t: 'sleeve', card: k }));
		pick.append(el('small', 'hint', '1 in 5 the dealer notices.'));
	}
	box.append(pick);
}
