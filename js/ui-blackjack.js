// Blackjack table: dealer at the top, player spots along the rail, bet chips and play buttons.
import { $, el, fmt, cardEl } from './ui.js';

const CHIPS = [10, 25, 100, 500];
const DEAL_GAP = 0.45; // seconds between dealer cards turning over
let revealed = 0; // last round whose results have already been animated in
let actionsKey = '';

// ctx: { isHost, turnEnds, act(move, amount), removeSeat(i) }
export function renderBlackjack(v, ctx) {
	const r = v.round;
	const done = r && r.phase === 'done';
	$('info').textContent = `Blackjack · Bets ${v.minBet}–${fmt(v.maxBet)}${v.roundNo ? ` · Round ${v.roundNo}` : ''}`;

	// Dealer. Cards turned over at the end come in one after another.
	const dealer = $('bj-dealer');
	dealer.replaceChildren();
	let delay = 0;
	const animateEnd = done && v.roundNo !== revealed;
	if (r) {
		const cards = el('div', 'bj-cards');
		r.dealer.forEach((c, k) => {
			const card = cardEl(c, `${v.roundNo}d${k}`, { delay: animateEnd ? delay : 0 });
			if (animateEnd && card.classList.contains('fresh')) delay += DEAL_GAP;
			cards.append(card);
		});
		dealer.append(cards);
		if (r.dealerTotal != null) dealer.append(el('div', 'bj-total' + (r.dealerTotal > 21 ? ' bust' : ''), r.dealerTotal > 21 ? `Bust ${r.dealerTotal}` : String(r.dealerTotal)));
	}
	if (animateEnd) revealed = v.roundNo;
	const reveal = (node) => {
		if (animateEnd) {
			node.classList.add('reveal');
			node.style.animationDelay = delay + 0.1 + 's';
		}
		return node;
	};

	// Middle message
	const msg = $('bj-msg');
	msg.replaceChildren();
	const me = v.seats[v.you];
	if (done) {
		const mine = r.hands.filter((h) => h.seat === v.you);
		if (mine.length) {
			const net = mine.reduce((t, h) => t + h.payout - h.bet, 0);
			msg.append(reveal(el('div', 'bj-net ' + (net > 0 ? 'up' : net < 0 ? 'down' : ''), net > 0 ? `You win ${fmt(net)}` : net < 0 ? `You lose ${fmt(-net)}` : 'Push')));
		}
	}
	if (!r || done) {
		const anyone = v.seats.filter(Boolean).length;
		let hint = '';
		if (me && me.sittingOut) hint = "You're sitting out.";
		else if (me && !me.bet) hint = 'Place your bet.';
		else if (ctx.isHost) hint = v.canDeal ? 'Deal when everyone has bet.' : '';
		else hint = 'Waiting for the deal…';
		if (anyone < 2 && !r) hint += ' Share the invite link to bring friends.';
		if (hint) msg.append(el('div', 'wait', hint));
	}

	// Player spots along the curve. Seat 0 is first base (dealer's left, your right).
	const box = $('bj-spots');
	box.replaceChildren();
	const seats = v.seats.map((s, i) => i).filter((i) => v.seats[i]);
	const n = seats.length;
	seats.forEach((i, k) => {
		const s = v.seats[i];
		const t = n === 1 ? 0.5 : k / (n - 1);
		const a = Math.PI * (0.12 + 0.76 * t);
		const spot = el('div', 'spot');
		spot.style.left = 50 + 42 * Math.cos(a) + '%';
		spot.style.top = 20 + 62 * Math.sin(a) + '%';
		spot.classList.toggle('me', i === v.you);
		spot.classList.toggle('away', !s.connected);
		spot.classList.toggle('sitting', s.sittingOut);

		const hands = r ? r.hands.map((h, hi) => [h, hi]).filter(([h]) => h.seat === i) : [];
		const handsBox = el('div', 'hands');
		for (const [h, hi] of hands) {
			const hb = el('div', 'hand');
			const active = r.phase === 'playing' && r.turn === hi;
			hb.classList.toggle('turn', active);
			if (done) hb.classList.add(h.payout > h.bet ? 'won' : h.payout === h.bet ? 'push' : 'lost');
			const cards = el('div', 'bj-cards fan');
			h.cards.forEach((c, k) => cards.append(cardEl(c, `${v.roundNo}h${hi}c${k}`)));
			hb.append(cards);
			const label = h.blackjack ? 'Blackjack' : h.total > 21 ? `Bust ${h.total}` : `${h.soft && h.total < 21 ? 'soft ' : ''}${h.total}`;
			const info = el('div', 'hand-info');
			info.append(el('span', 'bj-total small' + (h.total > 21 ? ' bust' : ''), label), el('span', 'chip-amt', fmt(h.bet) + (h.doubled ? ' ×2' : '')));
			hb.append(info);
			if (done && h.result) hb.append(reveal(el('div', 'result-tag', h.result + (h.payout > h.bet ? ` +${fmt(h.payout - h.bet)}` : ''))));
			if (active && ctx.turnEnds) {
				const bar = el('div', 'timer');
				bar.append(el('i'));
				hb.append(bar);
			}
			handsBox.append(hb);
		}
		if (!hands.length && s.bet > 0) {
			const pending = el('div', 'hand pending');
			pending.append(el('div', 'chip-stack', fmt(s.bet)));
			handsBox.append(pending);
		}
		spot.append(handsBox);

		const plate = el('div', 'plate');
		plate.append(el('span', 'name', s.name + (i === v.you ? ' (you)' : '')), el('span', 'stack', fmt(s.stack)));
		spot.append(plate);
		let tag = '';
		if (!s.connected) tag = 'Away';
		else if (s.sittingOut) tag = 'Sitting out';
		else if (!hands.length && (!r || done)) tag = s.bet > 0 ? 'Ready' : 'Betting…';
		if (tag) spot.append(el('div', 'tag', tag));
		if (ctx.isHost && !s.connected && !hands.some(([h]) => !done && !h.done)) {
			const rm = el('button', 'small remove', 'Remove');
			rm.addEventListener('click', () => ctx.removeSeat(i));
			spot.append(rm);
		}
		box.append(spot);
	});

	renderActions(v, ctx);
}

function renderActions(v, ctx) {
	const box = $('actions');
	const r = v.round;
	const me = v.seats[v.you];
	const L = v.legal;
	const betting = me && !me.sittingOut && (!r || r.phase === 'done');
	const key = JSON.stringify(['bj', L, betting, me && me.bet, me && me.stack, v.roundNo, r && r.turn, v.lastBet]);
	if (key === actionsKey) return;
	actionsKey = key;
	box.replaceChildren();
	box.classList.toggle('mine', !!L);

	if (L) {
		const h = r.hands[r.turn];
		const row = el('div', 'row');
		const btn = (cls, label, move, on = true) => {
			const b = el('button', cls, label);
			b.disabled = !on;
			b.addEventListener('click', () => ctx.act(move));
			row.append(b);
		};
		btn('hit', 'Hit', 'hit');
		btn('stand', 'Stand', 'stand');
		if (L.double) btn('double', `Double ${fmt(h.bet)}`, 'double');
		if (L.split) btn('split', 'Split', 'split');
		box.append(el('div', 'waiting', `Your hand: ${h.soft ? 'soft ' : ''}${h.total}`), row);
		return;
	}
	if (betting) {
		const bet = me.bet;
		const room = Math.min(v.maxBet, me.stack + bet);
		const wrap = el('div', 'bet-builder');
		const shown = el('div', 'bet-now', bet ? `Bet ${fmt(bet)}` : 'No bet');
		const chips = el('div', 'chips');
		for (const c of CHIPS) {
			const b = el('button', `chip c${c}`, String(c));
			b.disabled = bet + c > room;
			b.setAttribute('aria-label', `Add ${c}`);
			b.addEventListener('click', () => ctx.act('bet', bet + c));
			chips.append(b);
		}
		const row = el('div', 'row');
		if (bet) {
			const clear = el('button', 'small', 'Clear');
			clear.addEventListener('click', () => ctx.act('bet', 0));
			row.append(clear);
		} else if (v.lastBet && v.lastBet <= room) {
			const again = el('button', 'small primary', `Rebet ${fmt(v.lastBet)}`);
			again.addEventListener('click', () => ctx.act('bet', v.lastBet));
			row.append(again);
		}
		if (bet && bet * 2 <= room) {
			const dbl = el('button', 'small', '×2');
			dbl.addEventListener('click', () => ctx.act('bet', bet * 2));
			row.append(dbl);
		}
		wrap.append(shown, chips, row);
		box.append(wrap);
		return;
	}
	if (r && r.phase === 'playing' && r.turn >= 0) {
		const who = v.seats[r.hands[r.turn].seat];
		box.append(el('div', 'waiting', who ? `${who.name} to act…` : ''));
	}
}

export function resetBlackjackActions() {
	actionsKey = '';
}
