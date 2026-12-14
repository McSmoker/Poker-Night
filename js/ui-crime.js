// Try crime, played out: you sneak across a dark street, then either a piggy bank pops and the cash
// flies, or the sirens go and the bars come down. Each job shows once, over everything (the Bank
// window included). The money has already moved under it; this is the show.
import { $, el, fmt } from './ui.js';
import { avatar } from './sprites.js';
import { play } from './sound.js';

const SNEAK_MS = 1900;
const SHOW_MS = 4600;
const seen = new Set();
let ready = false;
let timers = [];

export function showCrimes(v) {
	const crimes = (v.bank && v.bank.crimes) || [];
	const fresh = crimes.filter((c) => !seen.has(c.id));
	crimes.forEach((c) => seen.add(c.id));
	if (!ready) {
		ready = true; // jobs from before this page opened don't replay
		return;
	}
	const c = fresh[fresh.length - 1];
	if (c) heist(v, c);
}

function heist(v, c) {
	const d = $('heist');
	if (!d) return;
	timers.forEach(clearTimeout);
	timers = [];
	const me = v.players[v.you];
	const street = el('div', 'heist-street');
	const walker = el('div', 'heist-walker');
	walker.append(avatar(me, 'walk', 'heist'), Object.assign(el('img', 'px heist-mask'), { src: 'img/crime-mask.png', alt: '' }));
	street.append(walker);
	const title = el('p', 'heist-title', c.kind === 'pick' ? `You go for ${c.victim}'s pocket` : c.kind === 'lookout' ? 'You try a job, with a lookout' : 'You try a job');
	title.append(el('span', 'dots', '…'));
	const out = el('p', 'heist-out');
	d.className = 'heist sneaking';
	d.replaceChildren(title, street, out);
	if (!d.open) d.showModal();
	play('sneak');

	timers.push(setTimeout(() => {
		walker.firstChild.replaceWith(avatar(me, c.ok ? 'cheer' : 'lose', 'heist'));
		if (c.ok) {
			d.className = 'heist got-away';
			street.append(Object.assign(el('img', 'px heist-piggy'), { src: 'img/props/piggybank.png', alt: '' }), el('b', 'heist-loot', `+${fmt(c.amount)}`));
			for (let k = 0; k < 7; k++) {
				const bill = el('span', 'heist-bill', '💵');
				bill.style.setProperty('--dx', `${(k - 3) * 26}px`);
				bill.style.animationDelay = `${k * 60}ms`;
				street.append(bill);
			}
			title.textContent = c.kind === 'pick' ? 'Light fingers!' : 'Clean getaway!';
			out.textContent = c.kind === 'pick' ? `You lifted ${fmt(c.amount)} from ${c.victim}. They'll notice, but not who.` : c.cut ? `You got away with ${fmt(c.amount)}. The lookout kept ${fmt(c.cut)}.` : `You got away with ${fmt(c.amount)}.`;
			play('chips');
			timers.push(setTimeout(() => play('win'), 250));
		} else {
			d.className = 'heist caught';
			street.append(Object.assign(el('img', 'px heist-bars'), { src: 'img/jail-bars.png', alt: '' }));
			title.replaceChildren(Object.assign(el('img', 'px heist-siren'), { src: 'img/props/t-siren.png', alt: '' }), ' Caught! ', Object.assign(el('img', 'px heist-siren'), { src: 'img/props/t-siren.png', alt: '' }));
			const min = Math.round(c.ms / 6000) / 10;
			const who = c.kind === 'pick' ? `${c.victim} caught your hand in their pocket. ` : '';
			out.textContent = `${who}${min} minute${min === 1 ? '' : 's'} in jail. Everyone on the floor can see you in the cell.`;
			play('siren');
		}
	}, SNEAK_MS));
	timers.push(setTimeout(close, SHOW_MS));
}

function close() {
	const d = $('heist');
	if (d && d.open) d.close();
}

const d = $('heist');
if (d) d.addEventListener('click', close); // a click skips the show
