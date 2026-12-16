// Crime, played out: you sneak across a dark street, then either the loot pops and the dirty cash
// flies, or the sirens go and the bars come down. Each crime shows once, over everything (the Bank
// window included). The money has already moved under it; this is the show. A level-up ends with
// a mugshot flash. Also here: the "Washed" pop when a won pot cleans your dirty chips.
import { $, el, fmt } from './ui.js';
import { avatar } from './sprites.js';
import { play } from './sound.js';
import { duration } from './bank.js';

const SNEAK_MS = 1900;
const SHOW_MS = 4600;
const MUG_MS = 2600;
const seen = new Set();
let ready = false;
let timers = [];
let showing = false; // a show is playing: the dialog stays open until it's over

// What you set out to do, and the loot's prop, per crime.
const PLAY = {
	shoplift: { go: 'You slip into the gift shop', prop: 'img/props/t-gift.png', ok: 'Out the door!' },
	pick: { go: (c) => `You go for ${c.victim}'s pocket`, prop: 'img/props/piggybank.png', ok: 'Light fingers!' },
	barburg: { go: 'You break into the bar after hours', prop: 'img/props/t-trophy.png', ok: 'Clean getaway!' },
	bankburg: { go: "You crack the bank's back room", prop: 'img/props/piggybank.png', ok: 'Clean getaway!' },
	robpot: { go: (c) => `You lunge for the pot at ${c.table}`, prop: 'img/props/t-trophy.png', ok: 'You grab the pot!' },
	rob: { go: (c) => `You hold up ${c.victim}`, prop: 'img/props/piggybank.png', ok: 'Hands up!' },
};
const text = (x, c) => (typeof x === 'function' ? x(c) : x);

export function showCrimes(v) {
	const crimes = (v.bank && v.bank.crimes) || [];
	const fresh = crimes.filter((c) => !seen.has(c.id));
	crimes.forEach((c) => seen.add(c.id));
	if (!ready) {
		ready = true; // crimes from before this page opened don't replay
		return;
	}
	const c = fresh[fresh.length - 1];
	if (c) heist(v, c);
}

function outcome(c) {
	if (c.ok) {
		if (c.kind === 'robpot' && !c.amount) return 'The pot was empty. Nothing to grab.';
		const what = c.kind === 'pick' ? `You lifted ${fmt(c.amount)} from ${c.victim}. They'll notice, but not who.` : c.kind === 'rob' ? `${c.victim} hands over ${fmt(c.amount)}.` : `You got away with ${fmt(c.amount)}${c.card ? ' and a bar card' : ''}.`;
		return `${what} It's dirty: bet it at a table to wash it.`;
	}
	const who = c.kind === 'pick' ? `${c.victim} caught your hand in their pocket. ` : c.kind === 'rob' ? `${c.victim} fought back. ` : '';
	const to = c.victim ? ` to ${c.victim}` : c.kind === 'robpot' ? ' to the players' : '';
	const debt = c.short ? ` (you couldn't pay ${fmt(c.short)} of it: that's extra time inside)` : '';
	return `${who}A ${fmt(c.fine)} fine${to}${debt} and ${duration(c.ms)} in jail.`;
}

function heist(v, c) {
	const d = $('heist');
	if (!d) return;
	timers.forEach(clearTimeout);
	timers = [];
	const me = v.players[v.you];
	const P = PLAY[c.kind] || PLAY.shoplift;
	const street = el('div', 'heist-street');
	const walker = el('div', 'heist-walker');
	walker.append(avatar(me, 'walk', 'heist'), Object.assign(el('img', 'px heist-mask'), { src: 'img/crime-mask.png', alt: '' }));
	street.append(walker);
	const title = el('p', 'heist-title', text(P.go, c));
	title.append(el('span', 'dots', '…'));
	const out = el('p', 'heist-out');
	d.className = 'heist sneaking';
	d.replaceChildren(title, street, out);
	showing = true;
	if (!d.open) d.showModal();
	play('sneak');

	timers.push(setTimeout(() => {
		walker.firstChild.replaceWith(avatar(me, c.ok ? 'cheer' : 'lose', 'heist'));
		if (c.ok) {
			d.className = 'heist got-away';
			street.append(Object.assign(el('img', 'px heist-piggy'), { src: P.prop, alt: '' }), el('b', 'heist-loot', `+${fmt(c.amount)}`));
			for (let k = 0; k < 7; k++) {
				const bill = el('span', 'heist-bill grimy-bill', '💵');
				bill.style.setProperty('--dx', `${(k - 3) * 26}px`);
				bill.style.animationDelay = `${k * 60}ms`;
				street.append(bill);
			}
			title.textContent = P.ok;
			if (c.xp) title.append(el('small', 'heist-xp', ` +${c.xp} XP`));
			out.textContent = outcome(c);
			play('chips');
			timers.push(setTimeout(() => play('win'), 250));
		} else {
			d.className = 'heist caught';
			street.append(Object.assign(el('img', 'px heist-bars'), { src: 'img/jail-bars.png', alt: '' }));
			title.replaceChildren(Object.assign(el('img', 'px heist-siren'), { src: 'img/props/t-siren.png', alt: '' }), ' Caught! ', Object.assign(el('img', 'px heist-siren'), { src: 'img/props/t-siren.png', alt: '' }));
			out.textContent = outcome(c);
			play('siren');
		}
	}, SNEAK_MS));
	if (c.levelUp) timers.push(setTimeout(() => mugshot(d, me, c.levelUp), SHOW_MS));
	timers.push(setTimeout(close, SHOW_MS + (c.levelUp ? MUG_MS : 0)));
}

// Level up: a flash, and you against the height chart holding your new title.
function mugshot(d, me, level) {
	const board = el('div', 'mug');
	const chart = el('div', 'mug-chart');
	chart.append(avatar(me, 'still', 'mug'));
	const plate = el('div', 'mug-plate');
	plate.append(el('b', '', me.name), el('small', '', level.toUpperCase()));
	chart.append(plate);
	board.append(chart);
	d.className = 'heist mugshot';
	d.replaceChildren(el('p', 'heist-title', `You're a ${level} now.`), board, el('p', 'heist-out', (level === 'Don' ? 'The barman will sell you something under the counter.' : 'New crimes are open at the Bank window.') + ' Your old crimes get easier too: look for the green +% at the Bank window.'));
	play('flash');
}

function close() {
	showing = false;
	const d = $('heist');
	if (d && d.open) d.close();
}

// The show can't be skipped: no click and no Escape closes it before it's over.
const d = $('heist');
if (d) {
	d.addEventListener('cancel', (e) => e.preventDefault());
	d.addEventListener('close', () => showing && d.showModal()); // the browser closed it anyway
}

// A pot you won had dirty chips of yours in it: "Washed 240" pops up over the table.
export function washPop(amount) {
	const host = $('table-view');
	if (!host || host.hidden) return;
	const p = el('div', 'wash-pop');
	p.append(el('i', 'chip c-g'), ` Washed ${fmt(amount)}`);
	host.append(p);
	play('register');
	setTimeout(() => p.remove(), 2400);
}
