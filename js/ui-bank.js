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
// The vault, the broke menu (ask the room) and crime only work on the floor.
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
	if (v.at) return [card("You're out of cash", el('p', 'hint', 'Leave the table and walk to the Bank window on the floor to ask the room for a loan, or turn to crime.'))];
	const out = [];
	if (b.me.overLimit) return [card('Nobody lends to you', el('p', 'hint', `You owe more than ${fmt(b.limit)}. Crime is still open.`))];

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

// A money figure in a tile: what it is, the amount.
function stat(label, value, cls = '') {
	const t = el('div', 'stat ' + cls);
	t.append(el('small', '', label), el('b', '', value));
	return t;
}

// One way to move money: a label, the amount (number and slider) and the buttons.
function moveRow(label, amt, ...btns) {
	const box = el('div', 'move-row');
	const row = el('div', 'move-btns');
	row.append(...btns);
	box.append(el('span', 'move-label', label), amt, row);
	return box;
}

// The vault: clean cash in, any money out. Banked money is safe from robbers and the gun, and it
// counts in the standings, but you can't bet it.
function vaultCard(v, send) {
	const me = v.bank.me;
	const stats = el('div', 'stats');
	stats.append(stat('In the bank', `🏦 ${fmt(me.banked)}`, 'banked'), stat('In hand', `💵 ${fmt(me.cash)}`));
	if (me.dirty) stats.append(stat('Dirty', fmt(me.dirty), 'dirty'));
	const kids = [stats];
	if (me.cash > 0) {
		const amt = num('dep-amt', me.cash, 1, me.cash, 1);
		kids.push(moveRow('Put in', amt, button('Bank it', 'primary small', () => send({ t: 'deposit', amount: vals['dep-amt'] }), me.busy), button('All', 'small', () => send({ t: 'deposit', amount: 'all' }), me.busy)));
	}
	if (me.banked > 0) {
		const amt = num('wd-amt', Math.min(me.banked, 500), 1, me.banked, 1);
		kids.push(moveRow('Take out', amt, button('Take it out', 'small', () => send({ t: 'withdraw-bank', amount: vals['wd-amt'] }), me.busy), button('All', 'small', () => send({ t: 'withdraw-bank', amount: me.banked }), me.busy)));
	}
	if (me.busy) kids.push(el('p', 'hint', 'Your chips are in a hand: the vault opens when it is over.'));
	kids.push(el('p', 'hint', me.dirty ? 'The bank only takes clean cash. Dirty chips come out clean from a pot you win: bet them at a table.' : "Banked money can't be bet or robbed, and it counts in the standings. Fines come out of it first."));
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

// A picker and a Go button, for crimes with a victim (a player or a table).
function targetPick(id, options, label, onGo, disabled) {
	const row = el('div', 'pick-row');
	const sel = el('select');
	sel.id = id;
	sel.setAttribute('aria-label', label);
	for (const [value, text] of options) sel.append(new Option(text, value));
	if (vals[id] != null && options.some(([x]) => String(x) === String(vals[id]))) sel.value = vals[id];
	vals[id] = sel.value;
	sel.addEventListener('change', () => (vals[id] = sel.value));
	row.append(sel, button('Go', 'small crime', () => onGo(sel.value), disabled));
	return row;
}

// Crime: for anyone with empty pockets. One XP bar; levels open the crimes above. Each crime is a
// small card: the odds, what it pays, what getting caught costs, and how to do it.
function crimeCard(v, send) {
	const b = v.bank;
	const me = b.me;
	const top = el('div', 'crime-top');
	top.append(rapSheet(me, b.levels));
	const status = el('div', 'crime-status');
	if (me.waiting) status.append(el('p', 'crime-wait', `You hang around ${me.waiting}, waiting for the showdown…`));
	else if (me.crimeBlock) {
		status.append(el('p', 'crime-block', me.crimeBlock));
		if (me.cash > 0 && !me.busy && /bank your cash/.test(me.crimeBlock)) status.append(button(`Bank all ${fmt(me.cash)} and empty your pockets`, 'small primary', () => send({ t: 'deposit', amount: 'all' })));
	} else status.append(el('p', 'crime-ready', 'Your pockets are empty. Pick a job.'));
	top.append(status);
	const kids = [top];
	const can = !me.crimeBlock;
	const pct2 = (x) => Math.round(x * 100) + '%';
	for (let lvl = 0; lvl < b.levels.length; lvl++) {
		const [lname, need] = b.levels[lvl];
		const open = me.level >= lvl;
		kids.push(el('h4', 'crime-level' + (open ? '' : ' locked'), open ? lname : `🔒 ${lname} · opens at ${need} XP`));
		const grid = el('div', 'crime-grid');
		const jobs = Object.entries(b.crimeMenu).filter(([, C]) => C.level === lvl);
		for (const [kind, C] of jobs) {
			const box = el('div', 'crime-opt' + (open ? '' : ' locked'));
			const take = C.take ? `${fmt(C.take[0])}–${fmt(C.take[1])}${kind === 'barburg' ? ' + a bar card' : ''}` : kind === 'robpot' ? 'the pot' : kind === 'rob' ? 'half their cash in hand' : `${pct2(C.share)} of their cash, at least ${fmt(C.min)}`;
			const fine = C.fine ? `fine ${fmt(C.fine)}` : kind === 'robpot' ? 'the pot back, to the players' : `${C.fineX > 1 ? C.fineX + '× ' : ''}what you went for, to them`;
			const head = el('div', 'crime-head');
			const odds = el('span', 'odds', pct2(C.odds));
			if (C.bonus > 0.001) odds.append(el('small', 'odds-up', ` +${pct2(C.bonus)}`)); // what your level adds
			head.append(el('b', '', C.title), odds);
			const facts = el('dl', 'crime-facts');
			facts.append(el('dt', '', 'Take'), el('dd', '', take), el('dt', '', 'Caught'), el('dd', '', `${fine} · ${secs(C.jail)} in jail`), el('dt', '', 'XP'), el('dd', '', `+${C.xp}`));
			box.append(head, facts);
			if (open) {
				if (C.target === 'player') {
					const marks = me.pickable.filter((j) => v.players[j]);
					if (marks.length) box.append(targetPick('tgt-' + kind, marks.map((j) => [j, `${v.players[j].name} · ${fmt((me.pockets || {})[j] || 0)} in hand`]), `${C.title}: who`, (j) => send({ t: 'crime', kind, target: Number(j) }), !can));
					else box.append(el('p', 'hint', 'Nobody with money in hand is within reach.'));
					const last = v.players[me.lastMark];
					if (last) box.append(el('p', 'hint', `Not ${last.name} again: you went after them last time.`));
				} else if (C.target === 'table') {
					const opts = me.robbable.map((id) => {
						const t = v.tables.find((x) => x.id === id);
						return [id, `${t ? t.title : id}${t && t.pot ? ` · pot ${fmt(t.pot)}` : ''}`];
					});
					if (opts.length) box.append(targetPick('tgt-' + kind, opts, `${C.title}: which table`, (id) => send({ t: 'crime', kind, target: id }), !can));
					else box.append(el('p', 'hint', 'No hand going right now.'));
				} else {
					const row = el('div', 'pick-row');
					row.append(button(C.title, 'small crime', () => send({ t: 'crime', kind }), !can));
					box.append(row);
				}
			}
			grid.append(box);
		}
		kids.push(grid);
	}
	// The Don's level: the gun.
	const gunBox = el('div', 'crime-opt gun' + (me.level >= b.gun.level ? '' : ' locked'));
	const gh = el('div', 'crime-head');
	gh.append(el('b', '', 'Shoot someone'), el('span', 'odds', 'always'));
	gunBox.append(gh, el('p', 'hint', `The bar sells a Don a gun under the counter: ${fmt(b.gun.price)} in dirty money. They die and their cash on hand is gone. Your bank is seized into the community chest, you go to jail for good, and the night ends.`));
	if (me.gun) {
		const marks = v.players.map((p, j) => (p && j !== v.you && !p.dead ? [j, p.name] : null)).filter(Boolean);
		gunBox.append(targetPick('tgt-gun', marks, 'Shoot who', (j) => {
			const p = v.players[Number(j)];
			if (p && confirm(`Shoot ${p.name}? The night ends at once.`)) send({ t: 'shoot', on: Number(j) });
		}, !can));
	} else if (me.level >= b.gun.level) gunBox.append(el('p', 'hint', 'You have no gun yet: ask at the bar.'));
	const gunGrid = el('div', 'crime-grid');
	gunGrid.append(gunBox);
	kids.push(gunGrid);
	const c = card('Crime', 'img/crime-mask.png', ...kids);
	c.classList.add('crime-card');
	return c;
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
		const kids = [];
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
		b.requests, myOffers, b.offers.filter((o) => o.to === v.you), me.overLimit,
		me.banked, me.dirty, me.xp, me.jobs, me.crimeBlock, me.waiting, me.pickable, me.lastMark, me.pockets, me.robbable, me.gun, me.dead, b.crimeMenu,
		v.players.map((p) => p && [p.name, p.dead]),
	]);
	jailEnds = mine.jailMs ? Date.now() + mine.jailMs : 0;
	if (key === shape) return tickJail();
	shape = key;

	const focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : '';
	// Two columns: your money on the left (vault, loans, debts, asks), crime on the right.
	const parts = [];
	const right = [];
	const forever = mine.jailMs > 864e5;
	if (mine.jailMs > 0) parts.push(card('In jail', jailScene(v), Object.assign(el('p', '', forever ? 'For the rest of the night.' : 'Out in '), { id: forever ? '' : 'jail-left' }), el('p', 'hint', forever ? 'You fired the shot.' : 'You got caught. When you get out you can try again, or ask for a loan.')));
	if (!v.at && !b.me.dead) {
		parts.push(bankHead());
		if (!mine.jailMs) parts.push(vaultCard(v, send));
	}
	if (b.me.broke && !mine.jailMs) parts.push(...brokeMenu(v, send));
	if (!v.at && !mine.jailMs && !b.me.dead) right.push(crimeCard(v, send));
	if (b.me.loan) parts.push(...myLoan(v, send));
	if (mine.debts.length) {
		const list = el('ul', 'debts');
		for (const d of mine.debts) list.append(el('li', '', `${fmt(d.amount)} to ${d.to}`));
		const cut = Math.min(b.garnish * mine.debts.length, b.garnishCap);
		parts.push(card('Your debts', 'img/props/t-hourglass.png', list, el('p', 'hint', `${pct(cut)} of every win goes to them, oldest first, until they're paid.`)));
	}
	if (b.me.owedTo) parts.push(el('p', 'hint owed', `Others owe you ${fmt(b.me.owedTo)}.`));
	parts.push(...requests(v, send));
	const head = parts[0] && parts[0].classList.contains('bank-head') ? [parts.shift()] : [];
	const left = el('div', 'bank-col');
	left.append(...parts);
	const cols = [left];
	if (right.length) {
		const r = el('div', 'bank-col');
		r.append(...right);
		cols.push(r);
	}
	box.replaceChildren(...head, ...cols);
	box.classList.toggle('two', right.length > 0);
	hasContent = parts.length + right.length > 0;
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
