// Hold'em and Seven Card Stud: the table and the action bar.
import { $, el, fmt, cardEl, seatOrder } from './ui.js';

let actionsKey = '';

// ctx: { isHost, turnEnds, act(move, amount), removeSeat(i) }
export function renderPoker(v, ctx) {
	const h = v.hand;
	const done = h && h.phase === 'done';
	const stud = v.variant === 'stud';
	$('info').textContent = stud
		? `Seven Card Stud · Ante ${5 * v.mult}, bring-in ${v.sb}${v.handNo ? ` · Hand ${v.handNo}` : ''}`
		: `Hold'em · Blinds ${v.sb}/${v.bb}${v.handNo ? ` · Hand ${v.handNo}` : ''}`;
	$('poker-table').classList.toggle('stud', stud);

	const winners = new Set();
	const hiCards = new Set();
	if (done && h.results) {
		for (const r of h.results) for (const w of r.winners) winners.add(w);
		if (h.showdown) {
			for (const w of h.results[0].winners) for (const c of v.seats[w].bestCards || []) hiCards.add(c);
		}
	}

	// Board, pot, result
	const board = $('p-board');
	board.replaceChildren();
	if (h) h.board.forEach((c, k) => board.append(cardEl(c, `${v.handNo}b${k}`, { hi: hiCards.has(c) })));
	const potShown = h ? (done ? h.pot : h.middle) : 0;
	$('p-pot').textContent = potShown ? `Pot ${fmt(potShown)}` : '';
	const result = $('p-result');
	result.replaceChildren();
	if (done && h.results) {
		for (const r of h.results) {
			const names = r.winners.map((i) => v.seats[i].name).join(' & ');
			const verb = r.winners.length > 1 ? 'split' : 'wins';
			result.append(el('div', '', `${names} ${verb} ${fmt(r.amount)}${r.hand ? ` · ${r.hand}` : ''}`));
		}
	} else if (!h) {
		const players = v.seats.filter(Boolean).length;
		result.append(el('div', 'wait', players < 2 ? 'Waiting for players… share the invite link.' : ctx.isHost ? 'Press Deal when everyone is here.' : 'Waiting for the host to deal.'));
	}

	// Seats around the oval with you at the bottom
	const seatsBox = $('p-seats');
	seatsBox.replaceChildren();
	const order = seatOrder(v.seats, v.you);
	order.forEach((i, k) => {
		const s = v.seats[i];
		const a = Math.PI / 2 + (k / order.length) * Math.PI * 2;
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

		const cards = el('div', 'cards');
		s.hole.forEach((c, k) => {
			const card = cardEl(c, `${v.handNo}s${i}c${k}`, { hi: hiCards.has(c) });
			// Stud: your face-down cards are lifted and dimmed so you know only you see them.
			if (stud && c != null && !s.up[k] && !(done && h.showdown)) card.classList.add('down');
			cards.append(card);
		});
		seat.append(cards);

		const plate = el('div', 'plate');
		plate.append(el('span', 'name', s.name + (i === v.you ? ' (you)' : '')), el('span', 'stack', fmt(s.stack)));
		if (!stud && i === v.button) plate.append(el('span', 'dealer', 'D'));
		seat.append(plate);

		let tag = '';
		if (!s.connected) tag = 'Away';
		else if (s.sittingOut) tag = 'Sitting out';
		else if (s.allIn && s.inHand && !s.folded) tag = 'All in';
		else if (s.folded) tag = 'Folded';
		else if (s.stack === 0 && !s.inHand) tag = 'Out of chips';
		if (s.best) tag = s.best;
		if (tag) seat.append(el('div', 'tag', tag));

		if (turn && ctx.turnEnds) {
			const bar = el('div', 'timer');
			bar.append(el('i'));
			seat.append(bar);
		}
		if (ctx.isHost && !s.connected && !(h && !done && s.inHand)) {
			const rm = el('button', 'small remove', 'Remove');
			rm.addEventListener('click', () => ctx.removeSeat(i));
			seat.append(rm);
		}
		seatsBox.append(seat);

		if (s.bet > 0) {
			const chip = el('div', 'bet', fmt(s.bet));
			chip.style.left = 50 + 26 * Math.cos(a) + '%';
			chip.style.top = 50 + 23 * Math.sin(a) + '%';
			seatsBox.append(chip);
		}
	});

	renderActions(v, ctx);
}

function renderActions(v, ctx) {
	const box = $('actions');
	const L = v.legal;
	const h = v.hand;
	const key = JSON.stringify(['poker', L, v.handNo]);
	if (key === actionsKey && L) return; // keep the slider where the player left it
	actionsKey = key;
	box.replaceChildren();
	box.classList.toggle('mine', !!L);
	if (!L) {
		if (h && h.phase !== 'done' && h.toAct >= 0) {
			const who = v.seats[h.toAct];
			box.append(el('div', 'waiting', who ? `${who.name} to act…` : ''));
		}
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
}
