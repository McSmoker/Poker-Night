// The Bank window: the vault, the broke menu, crime, your loan and debts, and other players' requests.
import { $, el, fmt, fitBank } from './ui.js';
import { avatar, intern } from './sprites.js';

const pct = (x) => Math.round(x * 100) + '%';
const vals = {}; // what's typed in, kept across redraws
let shape = '';
let jailEnds = 0;
let hasContent = false;

// The Bank is a window over the screen, opened from the Bank on the floor or the side panel. It's sized
// to the screen and scrolls inside itself. Returns false when there's nothing for you there.
// The vault, the broke menu (borrow, gamble) and crime only work on the floor.
export function openBank() {
	const d = $('bank-dlg');
	if (!hasContent) return false;
	if (!d.open) d.showModal();
	fitBank();
	return true;
}
export function closeBank() {
	const d = $('bank-dlg');
	if (d && d.open) d.close();
}
const dlg = $('bank-dlg');
if (dlg) {
	$('close-bank').addEventListener('click', closeBank);
	// A click on the dimmed backdrop (the dialog itself, outside its content) closes it.
	dlg.addEventListener('click', (e) => { if (e.target === dlg) closeBank(); });
}

function num(id, value, min, max, step = 10) {
	const box = el('div', 'amount');
	const range = el('input');
	Object.assign(range, { type: 'range', min, max, step, id: id + '-r' });
	const n = el('input', 'num');
	Object.assign(n, { type: 'number', min, max, id, inputMode: 'numeric' });
	const v = Math.max(min, Math.min(max, vals[id] ?? value));
	range.value = n.value = v;
	vals[id] = v;
	const set = (x) => {
		vals[id] = x;
		range.value = n.value = x;
		box.dispatchEvent(new Event('amount'));
	};
	range.addEventListener('input', () => set(Number(range.value)));
	n.addEventListener('input', () => set(Math.max(min, Math.min(max, Math.floor(Number(n.value) || min)))));
	box.append(range, n);
	return box;
}

// `icon` is a 16 px prop shown before the title (img/props/… or img/crime-mask.png).
function card(title, ...kids) {
	const c = el('div', 'bank-card');
	let icon = null;
	if (typeof kids[0] === 'string') icon = kids.shift();
	const h = el('h3', '', title);
	if (icon) h.prepend(Object.assign(el('img', 'px icon'), { src: icon, alt: '' }));
	c.append(h, ...kids);
	return c;
}

// The Bank window art with the owl at the counter, as the menu's heading.
function bankHead() {
	const h = el('h2', 'bank-head');
	const art = el('span', 'bank-art');
	const owl = intern('owl');
	owl.classList.add('clerk');
	art.append(Object.assign(el('img', 'px'), { src: 'img/bank-window.png', alt: '', width: 114, height: 111 }), owl);
	h.append(art, el('span', '', 'The Bank window'));
	return h;
}

// You, napping in the cell behind the bars.
function jailScene(v) {
	const s = el('div', 'jail-scene');
	s.setAttribute('aria-hidden', 'true');
	const back = Object.assign(el('img', 'px'), { src: 'img/jail-back.png', alt: '', width: 168, height: 152 });
	const bars = Object.assign(el('img', 'px bars'), { src: 'img/jail-bars.png', alt: '', width: 168, height: 152 });
	s.append(back, avatar(v.players[v.you], 'nap', 'jail'), bars);
	return s;
}

function button(text, cls, onClick, disabled = false) {
	const b = el('button', cls, text);
	b.disabled = disabled;
	b.addEventListener('click', onClick);
	return b;
}

function brokeMenu(v, send) {
	const b = v.bank;
	if (v.at) return [card("You're out of cash", el('p', 'hint', 'Leave the table and walk to the Bank window on the floor to borrow or gamble.'))];
	const out = [];
	const max = b.bankMax;

	// Bank loan and bank gamble share one amount.
	if (max >= 1) {
		const owe = el('p', 'hint');
		const amt = num('bank-amt', Math.min(500, max), Math.min(10, max), max, max >= 10 ? 10 : 1);
		const tiers = el('div', 'tiers');
		const draw = () => {
			const a = vals['bank-amt'];
			owe.textContent = `You owe ${fmt(Math.ceil(a * (1 + b.rate)))} (${pct(b.rate)} interest). It's due when the borrowed chips are gone.`;
			tiers.replaceChildren(
				...b.tiers.map((t, i) => {
					const part = Math.ceil(a * t);
					return button(`Pay back ${fmt(part)} before you lose ${fmt(part)}`, 'tier', () => send({ t: 'gamble', amount: a, tier: i }));
				}),
			);
		};
		amt.addEventListener('amount', draw);
		draw();
		out.push(
			card('Borrow from the bank', 'img/props/t-piggy.png', amt, owe, button('Borrow', 'primary', () => send({ t: 'bank', amount: vals['bank-amt'] }))),
			card(
				'Gamble with the bank',
				'img/props/t-siren.png',
				el('p', 'hint', `Same amount. Get your cash up to a part of it before you've lost that much, and that's all you pay back. Miss it and you owe ${b.penalty}× the loan.`),
				tiers,
			),
		);
	} else out.push(card('Borrow from the bank', 'img/props/t-piggy.png', el('p', 'hint', "There's no cash at the table for the bank to lend against.")));

	// Ask the table.
	if (b.me.asking) {
		const offers = b.offers.filter((o) => o.to === v.you);
		const list = el('ul', 'offers');
		for (const o of offers) {
			const who = v.players[o.from] ? v.players[o.from].name : 'Someone';
			const terms = o.kind === 'gamble' ? `as a gamble: pay back ${fmt(o.owed)} before you lose ${fmt(o.window)}` : `at ${pct(o.rate)}: you owe ${fmt(o.owed)}`;
			const li = el('li', '');
			li.append(el('span', '', `${who}: ${fmt(o.amount)} ${terms}`), button('Take it', 'primary small', () => send({ t: 'accept', id: o.id })));
			list.append(li);
		}
		if (!offers.length) list.append(el('li', 'hint', 'No offers yet.'));
		out.push(card(`You asked the table for ${fmt(b.me.asking)}`, list, button('Stop asking', 'small', () => send({ t: 'unask' }))));
	} else {
		const amt = num('ask-amt', 500, 10, 10000);
		out.push(card('Ask the table', 'img/props/t-gift.png', el('p', 'hint', 'Friends can offer you a loan or a gamble on their own terms.'), amt, button('Ask', '', () => send({ t: 'ask', amount: vals['ask-amt'] }))));
	}

	return out;
}

// The vault: clean cash in, any money out. Banked money is safe from robbers and the gun, and it
// counts in the standings, but you can't bet it.
function vaultCard(v, send) {
	const me = v.bank.me;
	const kids = [el('p', '', `In the bank: 🏦 ${fmt(me.banked)} · in hand: 💵 ${fmt(me.cash)}${me.dirty ? ` · 🦠 ${fmt(me.dirty)} dirty` : ''}`)];
	if (me.cash > 0) {
		const amt = num('dep-amt', me.cash, 1, me.cash, 1);
		const row = el('div', 'offer-row');
		row.append(button('Bank it', 'primary small', () => send({ t: 'deposit', amount: vals['dep-amt'] }), me.busy), button(`Bank all ${fmt(me.cash)}`, 'small', () => send({ t: 'deposit', amount: 'all' }), me.busy));
		kids.push(amt, row);
	}
	if (me.banked > 0) {
		const amt = num('wd-amt', Math.min(me.banked, 500), 1, me.banked, 1);
		kids.push(amt, button('Take it out', 'small', () => send({ t: 'withdraw-bank', amount: vals['wd-amt'] }), me.busy));
	}
	kids.push(el('p', 'hint', me.dirty ? "The bank only takes clean cash. Dirty chips come out clean from a pot you win: bet them at a table." : "Banked money can't be bet or robbed, and it counts in the standings. Fines come out of it first."));
	return card('The vault', 'img/props/t-piggy.png', ...kids);
}

// The rap sheet: your level and the XP bar to the next one.
export function rapSheet(me, levels, compact = false) {
	const box = el('div', 'rap' + (compact ? ' compact' : ''));
	const [name] = levels[me.level];
	const from = levels[me.level][1];
	const to = me.next;
	const bar = el('div', 'xp-bar');
	const fill = el('i', '');
	fill.style.width = to == null ? '100%' : `${Math.round(((me.xp - from) / (to - from)) * 100)}%`;
	bar.append(fill);
	bar.setAttribute('role', 'meter');
	bar.setAttribute('aria-valuemin', from);
	bar.setAttribute('aria-valuemax', to ?? me.xp);
	bar.setAttribute('aria-valuenow', me.xp);
	bar.setAttribute('aria-label', 'XP');
	box.append(el('b', 'rap-level', name), bar, el('small', '', to == null ? `${me.xp} XP · top of the ladder` : `${me.xp} / ${to} XP to ${levels[me.level + 1][0]} · ${me.jobs} job${me.jobs === 1 ? '' : 's'}`));
	return box;
}

const secs = ([a, b]) => (b < 120 ? `${a}–${b} s` : `${Math.round(a / 60)}–${Math.round(b / 60)} min`);

// Crime: for anyone with empty pockets. One XP bar; levels open the crimes above.
function crimeCard(v, send) {
	const b = v.bank;
	const me = b.me;
	const kids = [rapSheet(me, b.levels)];
	if (me.waiting) kids.push(el('p', 'crime-wait', `You hang around ${me.waiting}, waiting for the showdown…`));
	else if (me.crimeBlock) {
		const p = el('p', 'hint crime-block', me.crimeBlock);
		kids.push(p);
		if (me.cash > 0 && !me.busy && /bank your cash/.test(me.crimeBlock)) kids.push(button(`Bank all ${fmt(me.cash)} and empty your pockets`, 'small', () => send({ t: 'deposit', amount: 'all' })));
	}
	const can = !me.crimeBlock;
	const pct2 = (x) => Math.round(x * 100) + '%';
	for (let lvl = 0; lvl < b.levels.length; lvl++) {
		const [lname, need] = b.levels[lvl];
		const open = me.level >= lvl;
		const head = el('h4', 'crime-level' + (open ? '' : ' locked'), open ? lname : `🔒 ${lname} · ${need} XP`);
		kids.push(head);
		for (const [kind, C] of Object.entries(b.crimeMenu)) {
			if (C.level !== lvl) continue;
			const box = el('div', 'crime-opt' + (open ? '' : ' locked'));
			const take = C.take ? `${fmt(C.take[0])}–${fmt(C.take[1])}${kind === 'barburg' ? ' + a bar card' : ''}` : kind === 'robpot' ? 'the pot' : kind === 'rob' ? 'half their cash in hand' : `${pct2(C.share)} of their cash (at least ${fmt(C.min)})`;
			const fine = C.fine ? `fine ${fmt(C.fine)}` : kind === 'robpot' ? 'fine: the pot, to the players' : `fine ${C.fineX > 1 ? C.fineX + '× ' : ''}what you went for, to them`;
			box.append(el('b', '', C.title), el('p', 'hint', `${pct2(C.odds)} · ${take} · caught: ${fine}, ${secs(C.jail)} in jail · +${C.xp} XP`));
			if (open) {
				const row = el('div', 'pick-row');
				if (C.target === 'player') {
					const marks = me.pickable.filter((j) => v.players[j]);
					for (const j of marks) row.append(button(v.players[j].name, 'small crime', () => send({ t: 'crime', kind, target: j }), !can));
					if (!marks.length) row.append(el('span', 'hint', 'Nobody with money in hand is within reach.'));
				} else if (C.target === 'table') {
					for (const id of me.robbable) {
						const t = v.tables.find((x) => x.id === id);
						row.append(button(`${t ? t.title : id}${t && t.pot ? ` · pot ${fmt(t.pot)}` : ''}`, 'small crime', () => send({ t: 'crime', kind, target: id }), !can));
					}
					if (!me.robbable.length) row.append(el('span', 'hint', 'No hand going right now.'));
				} else row.append(button(C.title, 'small crime', () => send({ t: 'crime', kind }), !can));
				box.append(row);
			}
			kids.push(box);
		}
	}
	// The Don's level: the gun.
	const gunBox = el('div', 'crime-opt' + (me.level >= b.gun.level ? '' : ' locked'));
	gunBox.append(el('b', '', 'Shoot someone'), el('p', 'hint', `The bar sells a Don a gun under the counter: ${fmt(b.gun.price)} in dirty money. It always works. They die, you go to jail for good, and the night ends.`));
	if (me.gun) {
		const row = el('div', 'pick-row');
		v.players.forEach((p, j) => {
			if (!p || j === v.you || p.dead) return;
			row.append(button(`🔫 ${p.name}`, 'small crime', () => {
				if (confirm(`Shoot ${p.name}? The night ends at once.`)) send({ t: 'shoot', on: j });
			}, !can));
		});
		gunBox.append(row);
	} else if (me.level >= b.gun.level) gunBox.append(el('p', 'hint', 'You have no gun yet: ask at the bar.'));
	kids.push(gunBox);
	return card('Crime', 'img/crime-mask.png', ...kids);
}

function myLoan(v, send) {
	const b = v.bank;
	const L = b.me.loan;
	const lines = [el('p', '', `Borrowed chips left: ${fmt(L.left)} of ${fmt(L.amount)} · your own cash: ${fmt(b.me.cash)} · you owe ${fmt(L.owed)}`)];
	if (L.kind === 'gamble') lines.push(el('p', 'hint', `Gamble: get ${fmt(L.owed)} in cash before you've lost ${fmt(L.window)} (lost so far: ${fmt(L.spent)}). Miss it and you owe ${fmt(Math.ceil(L.amount * b.penalty))}.`));
	else lines.push(el('p', 'hint', "Losses come out of the borrowed chips first. When they're gone, the loan is paid from your cash, and what's missing becomes a debt."));
	const pay = button(L.kind === 'gamble' ? 'Pay it off in full' : `Pay ${fmt(Math.min(b.me.cash, L.owed))}`, '', () => send({ t: 'pay' }), !b.me.cash || b.me.busy);
	if (L.kind === 'gamble') pay.hidden = true; // a gamble is paid automatically when you have the cash
	return [card(`Your loan from ${L.from}`, ...lines, pay)];
}

function requests(v, send) {
	const b = v.bank;
	const out = [];
	if (b.me.broke) return out;
	for (const r of b.requests) {
		if (r.seat === v.you || !v.players[r.seat]) continue;
		const name = v.players[r.seat].name;
		const mine = b.offers.find((o) => o.from === v.you && o.to === r.seat);
		const maxLend = b.me.cash - 1;
		const kids = [el('p', 'hint', `The bank would charge ${pct(b.rate)}: ${fmt(Math.ceil(r.amount * (1 + b.rate)))} back on ${fmt(r.amount)}.`)];
		if (mine) {
			const terms = mine.kind === 'gamble' ? `a gamble (they pay back ${fmt(mine.owed)})` : `at ${pct(mine.rate)}`;
			kids.push(el('p', '', `Your offer: ${fmt(mine.amount)} ${terms}.`), button('Withdraw', 'small', () => send({ t: 'withdraw', id: mine.id })));
		} else if (maxLend < 1) kids.push(el('p', 'hint', 'You need cash of your own to lend.'));
		else {
			const id = 'lend-' + r.seat;
			const amt = num(id, Math.min(r.amount, maxLend), 1, maxLend, 1);
			const kind = el('select');
			kind.id = id + '-kind';
			kind.append(new Option('Loan at a rate', 'loan'), ...b.tiers.map((t, i) => new Option(`Gamble: they pay back ${pct(t)}`, 'g' + i)));
			kind.value = vals[kind.id] ?? 'loan';
			const rate = el('input', 'num');
			Object.assign(rate, { type: 'number', min: 0, max: b.maxRate * 100, step: 5, id: id + '-rate' });
			rate.value = vals[rate.id] ?? 25;
			const rateBox = el('label', 'rate');
			rateBox.append(rate, el('span', '', '% interest'));
			const sync = () => {
				vals[kind.id] = kind.value;
				vals[rate.id] = rate.value;
				rateBox.hidden = kind.value !== 'loan';
			};
			kind.addEventListener('change', sync);
			rate.addEventListener('input', sync);
			sync();
			const go = button('Offer', 'primary', () => {
				const terms = kind.value === 'loan' ? { rate: Number(rate.value) / 100 } : { gamble: Number(kind.value.slice(1)) };
				send({ t: 'offer', to: r.seat, amount: vals[id], ...terms });
			});
			const row = el('div', 'offer-row');
			row.append(kind, rateBox, go);
			kids.push(amt, row);
		}
		out.push(card(`${name} asks the table for ${fmt(r.amount)}`, ...kids));
	}
	return out;
}

export function renderBank(v, send) {
	const box = $('bank');
	const b = v.bank;
	if (!b || !b.me || v.ended) {
		// The night is over: the Bank closes.
		hasContent = false;
		shape = ''; // redraw when you're back on the floor
		closeBank();
		return;
	}
	const mine = b.seats[v.you] || { debts: [] };
	const myOffers = b.offers.filter((o) => o.from === v.you).map((o) => [o.id, o.to]);
	const me = b.me;
	const key = JSON.stringify([
		!!v.at, me.broke, me.asking, me.loan, me.cash, me.busy, mine.debts, mine.jailMs > 0, me.owedTo,
		b.requests, myOffers, b.offers.filter((o) => o.to === v.you), b.bankMax,
		me.banked, me.dirty, me.xp, me.jobs, me.crimeBlock, me.waiting, me.pickable, me.robbable, me.gun, me.dead, b.crimeMenu,
		v.players.map((p) => p && [p.name, p.dead]),
	]);
	jailEnds = mine.jailMs ? Date.now() + mine.jailMs : 0;
	if (key === shape) return tickJail();
	shape = key;

	const focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : '';
	const parts = [];
	const forever = mine.jailMs > 864e5;
	if (mine.jailMs > 0) parts.push(card('In jail', jailScene(v), Object.assign(el('p', '', forever ? 'For the rest of the night.' : 'Out in '), { id: forever ? '' : 'jail-left' }), el('p', 'hint', forever ? 'You fired the shot.' : 'You got caught. When you get out you can try again, or borrow.')));
	if (!v.at && !b.me.dead) {
		parts.push(bankHead());
		if (!mine.jailMs) parts.push(vaultCard(v, send));
	}
	if (b.me.broke && !mine.jailMs) parts.push(...brokeMenu(v, send));
	if (!v.at && !mine.jailMs && !b.me.dead) parts.push(crimeCard(v, send));
	if (b.me.loan) parts.push(...myLoan(v, send));
	if (mine.debts.length) {
		const list = el('ul', 'debts');
		for (const d of mine.debts) list.append(el('li', '', `${fmt(d.amount)} to ${d.to}`));
		const cut = Math.min(b.garnish * mine.debts.length, b.garnishCap);
		parts.push(card('Your debts', 'img/props/t-hourglass.png', list, el('p', 'hint', `${pct(cut)} of every win goes to them, oldest first, until they're paid.`)));
	}
	if (b.me.owedTo) parts.push(el('p', 'hint owed', `Others owe you ${fmt(b.me.owedTo)}.`));
	parts.push(...requests(v, send));
	box.replaceChildren(...parts);
	hasContent = parts.length > 0;
	if (!hasContent) closeBank();
	else fitBank();
	box.classList.toggle('broke', !!b.me.broke || mine.jailMs > 0);
	if (focus && $(focus)) $(focus).focus();
	tickJail();
}

function tickJail() {
	const p = $('jail-left');
	if (!jailEnds || !p) return;
	const left = Math.max(0, Math.ceil((jailEnds - Date.now()) / 1000));
	p.textContent = `Out in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
setInterval(tickJail, 1000);

export function resetBank() {
	shape = '';
}
