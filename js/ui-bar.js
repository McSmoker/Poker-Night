// The bar: a window on the floor that sells the Hustle cards (rules in js/bar.js).
import { $, el, fmt, fitBank } from './ui.js';

const INFO = {
	peek: ['img/props/t-siren.png', 'During a Stud hand, see one face-down card of a player who is still in. They find out someone looked, not who. Once a hand.'],
	mull: ['img/props/t-hourglass.png', 'At Stud, on your turn on 3rd street, swap a face-down card for a new one. At Street Dice, roll a come-out craps again.'],
};

let send = null;
let view = null;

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
	if ($('bar-dlg').open) draw();
}

function draw() {
	const v = view;
	if (!v || !v.cards) return;
	const cash = v.bank && v.bank.me ? v.bank.me.cash : 0;
	const box = $('bar');
	const kids = [el('h2', 'bank-head', 'The Bar · Hustle cards')];
	kids.push(el('p', 'hint', 'Paid in cash, never borrowed chips. The money leaves the game. You carry one of each.'));
	for (const [kind, card] of Object.entries(v.bar)) {
		const c = el('div', 'bank-card');
		const h = el('h3', '', `${card.title} · 💵 ${fmt(card.price)}`);
		h.prepend(Object.assign(el('img', 'px icon'), { src: INFO[kind][0], alt: '' }));
		const have = v.cards[kind] > 0;
		const b = el('button', have ? 'small' : 'primary', have ? 'You carry one' : `Buy for ${fmt(card.price)}`);
		b.disabled = have || cash < card.price;
		b.addEventListener('click', () => send({ t: 'buy', card: kind }));
		c.append(h, el('p', 'hint', INFO[kind][1]), b);
		if (!have && cash < card.price) c.append(el('p', 'hint', `You have ${fmt(cash)} in cash.`));
		kids.push(c);
	}
	box.replaceChildren(...kids);
}
