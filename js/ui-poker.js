// Hold'em, Seven Card Stud, Five Card Draw and Blackjack: the table and the action bar.
import { $, el, fmt, cardEl, seatOrder, setChips, forgetChips, flyChips, centerIn } from './ui.js';
import { avatar } from './sprites.js';

let actionsKey = '';
// Five Card Draw: the cards you picked to swap (positions), for the hand and draw they belong to.
let picked = { key: '', ks: [] };
// What the table looked like last time, so chips can move: bets into the pot, the pot to the winner.
let last = { handNo: null, bets: {}, paid: null };

const cashOf = (v, i) => {
	const p = v.players && v.players[i];
	const loaned = p ? p.loaned : 0;
	const dirty = p ? p.dirty : 0;
	return [v.seats[i].stack - loaned - dirty, loaned, dirty];
};

// Dirty chips: a grimy chip and what's left to wash.
function dirtySpan(n) {
	const d = el('span', 'dirty-tag');
	d.append(' ', el('i', 'chip c-g grimy'), fmt(n));
	d.title = 'Dirty money: a won pot washes it';
	return d;
}

// ctx: { isHost, act(move, amount), removeSeat(i) }
export function renderPoker(v, ctx) {
	const h = v.hand;
	const done = h && h.phase === 'done';
	const stud = v.variant === 'stud';
	const five = v.variant === 'draw';
	const bj = v.variant === 'bj';
	const no = v.handNo ? ` · Hand ${v.handNo}` : '';
	$('info').textContent = stud
		? `Seven Card Stud · Ante ${5 * v.mult}, bring-in ${v.sb}${no}`
		: five ? `Five Card Draw · Blinds ${v.sb}/${v.bb}${no}${h && h.phase !== 'done' ? ` · ${h.phase}` : ''}`
		: bj ? `Blackjack · ${fmt(v.bet)} each, closest to 21 wins${no}`
		: `Hold'em · Blinds ${v.sb}/${v.bb}${no}`;
	$('poker-table').classList.toggle('stud', stud || five);
	$('poker-table').classList.toggle('bj', bj);
	const drawing = !!(v.legal && v.legal.draw);
	const pickKey = `${v.handNo}:${drawing}`;
	if (picked.key !== pickKey) picked = { key: pickKey, ks: [] };

	const winners = new Set();
	const hiCards = new Set();
	if (done && h.results) {
		for (const r of h.results) for (const w of r.winners) winners.add(w);
		if (h.showdown) {
			for (const w of h.results[0].winners) for (const c of (v.seats[w] && v.seats[w].bestCards) || []) hiCards.add(c);
		}
	}

	// Board, pot, result
	const board = $('p-board');
	board.replaceChildren();
	if (h) h.board.forEach((c, k) => board.append(cardEl(c, `${v.handNo}b${k}`, { hi: hiCards.has(c) })));
	// The pot as chips in the middle; at the end of the hand they go to the winner.
	if (v.handNo !== last.handNo && last.handNo != null) forgetChips('p:pot', true);
	const potShown = h && !done ? h.middle : 0;
	setChips($('p-chips'), potShown, 'p:pot');
	$('p-pot').textContent = potShown ? `Pot ${fmt(potShown)}` : '';
	const result = $('p-result');
	result.replaceChildren();
	if (done && h.results) {
		for (const r of h.results) {
			const names = r.winners.map((i) => (v.seats[i] ? v.seats[i].name : v.players[i] ? v.players[i].name : 'Someone')).join(' & ');
			const verb = r.winners.length > 1 ? 'split' : 'wins';
			if (r.push) result.append(el('div', '', `A tie, ${r.hand}: both bets go back`));
			else result.append(el('div', '', `${names} ${verb} ${fmt(r.amount)}${r.hand ? ` · ${r.hand}` : ''}`));
		}
	} else if (!h) {
		const players = v.seats.filter(Boolean).length;
		result.append(el('div', 'wait', players < 2 ? 'Waiting for players to sit down…' : 'Waiting for the dealer.'));
	}

	// Seats around the oval with you at the bottom
	const seatsBox = $('p-seats');
	seatsBox.replaceChildren();
	const at = {}; // seat -> where its plate and its bet sit, in % of the table
	const order = seatOrder(v.seats, v.you);
	order.forEach((i, k) => {
		const s = v.seats[i];
		const a = Math.PI / 2 + (k / order.length) * Math.PI * 2;
		at[i] = { x: 50 + 43 * Math.cos(a), y: 50 + 41 * Math.sin(a), bx: 50 + 26 * Math.cos(a), by: 50 + 23 * Math.sin(a) };
		const seat = el('div', 'seat');
		seat.style.left = 50 + 43 * Math.cos(a) + '%';
		seat.style.top = 50 + 41 * Math.sin(a) + '%';
		const turn = h && !done && h.toAct === i;
		seat.classList.toggle('me', i === v.you);
		seat.classList.toggle('turn', !!turn);
		seat.classList.toggle('folded', s.inHand && s.folded);
		seat.classList.toggle('out', !s.inHand && !!h);
		seat.classList.toggle('away', !s.connected);
		seat.classList.toggle('winner', winners.has(i));

		// The player's sprite shows what's happening to them: thinking on their turn, cheering a
		// win, hanging their head at a lost showdown, waving when broke, napping when away.
		const lost = done && h.showdown && s.inHand && !s.folded && !winners.has(i);
		const anim = !s.connected ? 'nap' : winners.has(i) ? 'cheer' : lost ? 'lose' : turn ? 'type' : s.stack === 0 && !s.inHand ? 'help' : 'still';
		seat.append(avatar(v.players[i] || { name: s.name }, anim, `p${i}:${v.handNo}`));
		seat.classList.toggle('all-in', !!(s.allIn && s.inHand && !s.folded));

		const cards = el('div', 'cards');
		s.hole.forEach((c, k) => {
			const card = cardEl(c, `${v.handNo}s${i}c${k}`, { hi: hiCards.has(c) });
			// Stud and Blackjack: your face-down cards are lifted and dimmed so you know only you see them.
			if ((stud || bj) && c != null && !s.up[k] && !(done && h.showdown)) card.classList.add('down');
			// Five Card Draw: at your draw, click the cards you want to swap.
			if (drawing && i === v.you) {
				card.classList.add('pickable');
				card.classList.toggle('picked', picked.ks.includes(k));
				card.tabIndex = 0;
				card.setAttribute('role', 'checkbox');
				card.setAttribute('aria-checked', String(picked.ks.includes(k)));
				const toggle = () => {
					if (picked.ks.includes(k)) picked.ks = picked.ks.filter((x) => x !== k);
					else if (picked.ks.length < v.legal.draw.max) picked.ks = [...picked.ks, k];
					else return;
					actionsKey = '';
					renderPoker(v, ctx);
				};
				card.addEventListener('click', toggle);
				card.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle()));
			}
			cards.append(card);
		});
		seat.append(cards);

		const plate = el('div', 'plate');
		const [cash, loaned, dirty] = cashOf(v, i);
		const money = el('span', 'stack', `💵 ${fmt(cash)}`);
		if (loaned) money.append(el('span', 'loan', ` 💸 ${fmt(loaned)}`));
		if (dirty) money.append(dirtySpan(dirty));
		const owes = v.players[i] ? v.players[i].owes : 0;
		if (owes) money.append(el('span', 'owes', ` 🧾 ${fmt(owes)}`));
		const bounty = v.players[i] ? v.players[i].bounty : 0;
		if (bounty) money.append(el('span', 'bounty-pill', ` 🎯 ${fmt(bounty)}`));
		plate.append(el('span', 'name', s.name + (i === v.you ? ' (you)' : '')), money);
		if (!stud && !bj && i === v.button) plate.append(Object.assign(el('span', 'dealer', 'D'), { title: 'The button: acts last' }));
		seat.append(plate);

		let tag = '';
		if (!s.connected) tag = 'Away';
		else if (v.table && v.table.leavingAll.includes(i) && !(h && !done && s.inHand)) tag = 'Leaving';
		else if (s.allIn && s.inHand && !s.folded) tag = 'All in';
		else if (s.folded) tag = 'Folded';
		else if (s.stack === 0 && !s.inHand) tag = 'Out of chips';
		else if (bj && h && !done && s.inHand && s.busted) tag = `Bust · ${s.total}`;
		else if (bj && h && !done && s.inHand) tag = s.total != null ? `${s.total}${s.stood ? ' · stands' : ''}` : `showing ${s.showing}${s.stood ? ' · stands' : ''}`;
		else if (five && h && h.swaps && h.swaps[i] != null && s.inHand) tag = h.swaps[i] ? `drew ${h.swaps[i]}` : 'stood pat';
		if (s.best) tag = s.best;
		if (tag) seat.append(el('div', 'tag', tag));

		if (ctx.isHost && !s.connected && !(h && !done && s.inHand)) {
			const rm = el('button', 'small remove', 'Remove');
			rm.addEventListener('click', () => ctx.removeSeat(i));
			seat.append(rm);
		}
		seatsBox.append(seat);

		if (s.bet > 0) {
			const bet = el('div', 'bet');
			const stack = el('div');
			setChips(stack, s.bet, `p:bet${i}:`);
			stack.classList.toggle('grimy', !!(v.players[i] && v.players[i].dirtyIn)); // dirty chips are bet first
			bet.append(stack, el('span', 'amt', fmt(s.bet)));
			bet.style.left = at[i].bx + '%';
			bet.style.top = at[i].by + '%';
			seatsBox.append(bet);
		} else if (last.handNo != null) forgetChips(`p:bet${i}:`, true);
	});

	moveChips(v, at);

	renderActions(v, ctx);
}

// Bets that left the felt slide into the pot; a finished pot slides to whoever won it.
function moveChips(v, at) {
	const h = v.hand;
	const box = $('poker-table').querySelector('.table');
	const same = h && v.handNo === last.handNo;
	const px = (p) => ({ x: (p.x / 100) * box.offsetWidth, y: (p.y / 100) * box.offsetHeight });
	const pot = centerIn(box, $('p-chips'));
	let swept = false;
	if (same) {
		for (const [i, amount] of Object.entries(last.bets)) {
			const s = v.seats[i];
			if (s && s.bet < amount && at[i]) {
				flyChips(box, amount - s.bet, px({ x: at[i].bx, y: at[i].by }), pot, { duration: 450 });
				swept = true;
			}
		}
	}
	if (same && h.phase === 'done' && h.results && last.paid !== v.handNo) {
		for (const r of h.results) {
			const each = Math.floor(r.amount / r.winners.length);
			for (const w of r.winners) if (at[w]) flyChips(box, each, pot, px(at[w]), { delay: swept ? 550 : 250, duration: 750 });
		}
	}
	if (h && h.phase === 'done') last.paid = v.handNo;
	last.handNo = v.handNo;
	last.bets = {};
	v.seats.forEach((s, i) => s && s.bet > 0 && (last.bets[i] = s.bet));
}

function renderActions(v, ctx) {
	const box = $('actions');
	const L = v.legal;
	const h = v.hand;
	const key = JSON.stringify(['poker', L, v.handNo, v.watching, picked.ks, h && h.toAct]);
	if (key === actionsKey && L) return; // keep the slider where the player left it
	actionsKey = key;
	box.replaceChildren();
	box.classList.toggle('mine', !!L);
	if (!L) {
		if (v.watching) box.append(el('div', 'waiting', 'Watching from the rail. Face-down cards stay hidden.'));
		else if (h && h.phase !== 'done' && h.toAct >= 0) {
			const who = v.seats[h.toAct];
			const doing = h.phase === 'the draw' ? 'is drawing' : 'to act';
			box.append(el('div', 'waiting', who ? `${who.name} ${doing}…` : ''));
		}
		return;
	}
	// Five Card Draw: swap the cards you picked, or stand pat.
	if (L.draw) {
		const n = picked.ks.length;
		box.append(el('div', 'hint', `Click up to ${L.draw.max} of your cards to swap them for new ones.`));
		const go = el('button', 'raise-go', n ? `Swap ${n} card${n > 1 ? 's' : ''}` : 'Stand pat');
		go.addEventListener('click', () => ctx.act('draw', undefined, { cards: picked.ks.slice() }));
		const row = el('div', 'row');
		row.append(go);
		if (n) {
			const clear = el('button', '', 'Keep all');
			clear.addEventListener('click', () => {
				picked.ks = [];
				actionsKey = '';
				renderPoker(v, ctx);
			});
			row.append(clear);
		}
		box.append(row);
		return;
	}
	// Blackjack: hit or stand, and the betting rounds (check or raise one bet; call or fold).
	if (v.variant === 'bj') {
		const me = v.seats[v.you];
		const opps = v.seats.filter((s, i) => s && i !== v.you && s.inHand && !s.folded && !s.busted);
		const row = el('div', 'row');
		const btn = (cls, text, move) => {
			const b = el('button', cls, text);
			b.addEventListener('click', () => ctx.act(move));
			row.append(b);
		};
		if (L.stand) {
			if (L.hit) btn('call', 'Hit', 'hit');
			btn('raise-go', 'Stand', 'stand');
			box.append(el('div', 'hint', L.hit ? `You have ${me.total}. Over 21 loses.` : `You have ${me.total}.`), row);
			return;
		}
		const theirs = opps.map((o) => `${o.name} shows ${o.showing}${o.stood ? ' and stands' : ''}`).join(', ');
		if (L.fold) {
			btn('fold', 'Fold', 'fold');
			btn('call', `Call ${fmt(L.call)}`, 'call');
		} else {
			btn('call', 'Check', 'check');
			if (L.raise) btn('raise-go', `Raise ${fmt(L.raise)}`, 'raise');
		}
		box.append(el('div', 'hint', `You have ${me.total}. ${theirs}.`), row);
		return;
	}
	const me = v.seats[v.you];
	const fold = el('button', 'fold', 'Fold');
	fold.addEventListener('click', () => ctx.act('fold'));
	const passive = el('button', 'call', L.check ? 'Check' : `Call ${fmt(L.call)}${L.call >= me.stack ? ' (all in)' : ''}`);
	passive.addEventListener('click', () => ctx.act(L.check ? 'check' : 'call'));
	const row = el('div', 'row');
	row.append(fold, passive);
	box.append(row);

	if (L.raise) {
		const { min, max } = L.raise;
		const raise = el('div', 'raise');
		const slider = el('input');
		slider.type = 'range';
		slider.min = min;
		slider.max = max;
		slider.step = 1;
		slider.value = min;
		const num = el('input', 'num');
		num.type = 'number';
		num.min = min;
		num.max = max;
		num.value = min;
		num.inputMode = 'numeric';
		const go = el('button', 'raise-go');
		const verb = L.isBet ? 'Bet' : 'Raise to';
		const set = (val) => {
			let x = Math.round(Number(val) || min);
			x = Math.max(min, Math.min(max, x));
			slider.value = x;
			num.value = x;
			go.textContent = x === max ? `All in ${fmt(x)}` : `${verb} ${fmt(x)}`;
			go.dataset.to = x;
		};
		slider.addEventListener('input', () => set(slider.value));
		num.addEventListener('change', () => set(num.value));
		go.addEventListener('click', () => ctx.act('raise', Number(go.dataset.to)));

		const presets = el('div', 'presets');
		const toCall = L.currentBet - L.myBet;
		const potAfterCall = v.hand.pot + toCall;
		const options = [
			['Min', min],
			['½ pot', L.currentBet + Math.round(potAfterCall / 2)],
			['Pot', L.currentBet + potAfterCall],
			['All in', max],
		];
		for (const [label, to] of options) {
			const b = el('button', 'small', label);
			b.addEventListener('click', () => set(to));
			presets.append(b);
		}
		set(min);
		raise.append(presets, slider, num, go);
		box.append(raise);
	}
}

export function resetPokerActions() {
	actionsKey = '';
	picked = { key: '', ks: [] };
	last = { handNo: null, bets: {}, paid: null };
	forgetChips('p:');
}
