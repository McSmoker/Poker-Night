// Pure blackjack rules: everyone at the table plays against the dealer. No DOM, no network.
// Cards are the same ints as poker.js (rank = c >> 2, suit = c & 3); the shoe holds six decks.
//
// House rules: 6 decks, dealer stands on soft 17, dealer peeks for blackjack, blackjack pays 3:2,
// double on any first two cards (also after a split), split any two cards of the same value up to
// four hands, split aces get one card each. No insurance, no surrender.

import { randInt, cardName } from './poker.js';

const DECKS = 6;
const RESHUFFLE_AT = 78; // cut card: about a quarter of the shoe left
const MAX_HANDS = 4;

export const cardValue = (c) => {
	const r = c >> 2; // 0 = deuce … 12 = ace
	if (r === 12) return 11;
	return r >= 8 ? 10 : r + 2;
};

// Best total of a hand; soft means an ace is still counted as 11.
export function handTotal(cards) {
	let total = 0;
	let aces = 0;
	for (const c of cards) {
		total += cardValue(c);
		if (c >> 2 === 12) aces++;
	}
	while (total > 21 && aces > 0) {
		total -= 10;
		aces--;
	}
	return { total, soft: aces > 0 };
}

export const isBlackjack = (cards) => cards.length === 2 && handTotal(cards).total === 21;

export function newShoe(rand = randInt) {
	const s = [];
	for (let d = 0; d < DECKS; d++) for (let c = 0; c < 52; c++) s.push(c);
	for (let i = s.length - 1; i > 0; i--) {
		const j = rand(i + 1);
		[s[i], s[j]] = [s[j], s[i]];
	}
	return s;
}

// seats and log are shared with the room (see room.js).
export function newBlackjack(opts = {}) {
	const seats = opts.seats ?? Array(8).fill(null);
	return {
		seats,
		log: opts.log ?? [],
		minBet: opts.minBet ?? 10,
		maxBet: opts.maxBet ?? 500,
		bets: Array(seats.length).fill(0), // placed for the next round, already off the stack
		lastBets: Array(seats.length).fill(0),
		shoe: [],
		ptr: 0,
		roundNo: 0,
		round: null,
	};
}

function say(g, text) {
	g.log.push(text);
	if (g.log.length > 60) g.log.splice(0, g.log.length - 60);
}

export const roundLive = (g) => !!g.round && g.round.phase === 'playing';

function draw(g) {
	return g.shoe[g.ptr++];
}

const canBet = (s) => !!s && s.connected && !s.sittingOut;

// Puts `amount` down for the next round (0 takes the bet back).
export function placeBet(g, i, amount) {
	const s = g.seats[i];
	if (!s) throw new Error('No such seat.');
	if (roundLive(g)) throw new Error('Wait for this round to finish.');
	if (s.sittingOut) throw new Error("You're sitting out.");
	const a = Math.floor(Number(amount));
	if (!Number.isFinite(a) || a < 0) throw new Error('Bad bet.');
	if (a > 0 && a < g.minBet) throw new Error(`Minimum bet is ${g.minBet}.`);
	if (a > g.maxBet) throw new Error(`Maximum bet is ${g.maxBet}.`);
	if (a > s.stack + g.bets[i]) throw new Error("You don't have that many chips.");
	s.stack += g.bets[i] - a;
	g.bets[i] = a;
}

export function refundBet(g, i) {
	if (g.bets[i] && g.seats[i]) g.seats[i].stack += g.bets[i];
	g.bets[i] = 0;
}

export const canDeal = (g) => !roundLive(g) && g.bets.some((b, i) => b > 0 && g.seats[i]);

// Everyone who could play has a bet down.
export const allBetsIn = (g) => canDeal(g) && g.seats.every((s, i) => !canBet(s) || g.bets[i] > 0 || s.stack < g.minBet);

// opts.shoe: a fixed card order (tests), consumed from the front.
export function deal(g, opts = {}) {
	if (roundLive(g)) throw new Error('A round is already in progress.');
	if (!canDeal(g)) throw new Error('Nobody has a bet down.');
	if (opts.shoe) {
		g.shoe = opts.shoe.slice();
		g.ptr = 0;
	} else if (g.shoe.length - g.ptr < RESHUFFLE_AT) {
		g.shoe = newShoe(opts.rand);
		g.ptr = 0;
		say(g, 'Fresh shoe.');
	}
	g.roundNo++;
	const hands = [];
	g.seats.forEach((s, i) => {
		if (s && g.bets[i] > 0) {
			hands.push({ seat: i, cards: [], bet: g.bets[i], done: false, doubled: false, split: false, result: null, payout: 0 });
			g.lastBets[i] = g.bets[i];
			g.bets[i] = 0;
		}
	});
	const r = { no: g.roundNo, phase: 'playing', dealer: [], hands, turn: -1 };
	g.round = r;
	say(g, `— Round ${g.roundNo} —`);
	for (let k = 0; k < 2; k++) {
		for (const h of hands) h.cards.push(draw(g));
		r.dealer.push(draw(g));
	}
	// Dealer peeks with an ace or ten showing.
	if (isBlackjack(r.dealer)) {
		say(g, `Dealer has blackjack: ${r.dealer.map(cardName).join(' ')}.`);
		return settle(g);
	}
	for (const h of hands) if (isBlackjack(h.cards)) h.done = true;
	advance(g);
}

export function legalMoves(g, i) {
	const r = g.round;
	if (!roundLive(g) || r.turn < 0) return null;
	const h = r.hands[r.turn];
	if (h.seat !== i) return null;
	const s = g.seats[i];
	const two = h.cards.length === 2;
	const sameValue = two && cardValue(h.cards[0]) === cardValue(h.cards[1]);
	return {
		hit: true,
		stand: true,
		double: two && s.stack >= h.bet,
		split: sameValue && s.stack >= h.bet && r.hands.filter((x) => x.seat === i).length < MAX_HANDS,
	};
}

export function act(g, i, move) {
	const L = legalMoves(g, i);
	if (!L) throw new Error("It's not your turn.");
	const r = g.round;
	const h = r.hands[r.turn];
	const s = g.seats[i];
	switch (move) {
		case 'hit': {
			h.cards.push(draw(g));
			const t = handTotal(h.cards).total;
			if (t > 21) say(g, `${s.name} hits and busts with ${t}.`);
			if (t >= 21) h.done = true;
			break;
		}
		case 'stand':
			h.done = true;
			say(g, `${s.name} stands on ${handTotal(h.cards).total}.`);
			break;
		case 'double': {
			if (!L.double) throw new Error("You can't double now.");
			s.stack -= h.bet;
			h.bet *= 2;
			h.doubled = true;
			h.cards.push(draw(g));
			h.done = true;
			say(g, `${s.name} doubles to ${h.bet} and gets ${cardName(h.cards[2])}: ${handTotal(h.cards).total}.`);
			break;
		}
		case 'split': {
			if (!L.split) throw new Error("You can't split now.");
			s.stack -= h.bet;
			const aces = h.cards[0] >> 2 === 12;
			const other = { seat: i, cards: [h.cards.pop()], bet: h.bet, done: false, doubled: false, split: true, result: null, payout: 0 };
			h.split = true;
			r.hands.splice(r.turn + 1, 0, other);
			h.cards.push(draw(g));
			other.cards.push(draw(g));
			say(g, `${s.name} splits.`);
			for (const x of [h, other]) {
				if (aces || handTotal(x.cards).total === 21) x.done = true;
			}
			break;
		}
		default:
			throw new Error('Unknown move.');
	}
	advance(g);
}

// Default move when a turn times out or the player has left.
export function timeout(g) {
	const r = g.round;
	if (!roundLive(g) || r.turn < 0) return;
	act(g, r.hands[r.turn].seat, 'stand');
}

function advance(g) {
	const r = g.round;
	for (let k = 0; k < r.hands.length; k++) {
		const h = r.hands[k];
		if (h.done) continue;
		if (!g.seats[h.seat] || !g.seats[h.seat].connected) {
			h.done = true;
			continue;
		}
		r.turn = k;
		return;
	}
	r.turn = -1;
	dealerPlays(g);
}

function dealerPlays(g) {
	const r = g.round;
	const needed = r.hands.some((h) => handTotal(h.cards).total <= 21 && !(isBlackjack(h.cards) && !h.split));
	if (needed) {
		while (handTotal(r.dealer).total < 17) r.dealer.push(draw(g));
	}
	const t = handTotal(r.dealer).total;
	say(g, `Dealer has ${r.dealer.map(cardName).join(' ')}: ${t > 21 ? `busts with ${t}` : t}.`);
	settle(g);
}

function settle(g) {
	const r = g.round;
	r.phase = 'done';
	r.turn = -1;
	const dealerBJ = isBlackjack(r.dealer);
	const d = handTotal(r.dealer).total;
	for (const h of r.hands) {
		const t = handTotal(h.cards).total;
		const natural = isBlackjack(h.cards) && !h.split;
		if (natural && !dealerBJ) [h.result, h.payout] = ['Blackjack', h.bet + Math.floor((h.bet * 3) / 2)];
		else if (natural && dealerBJ) [h.result, h.payout] = ['Push', h.bet];
		else if (dealerBJ) [h.result, h.payout] = ['Lose', 0];
		else if (t > 21) [h.result, h.payout] = ['Bust', 0];
		else if (d > 21 || t > d) [h.result, h.payout] = ['Win', h.bet * 2];
		else if (t === d) [h.result, h.payout] = ['Push', h.bet];
		else [h.result, h.payout] = ['Lose', 0];
		const s = g.seats[h.seat];
		if (s) {
			s.stack += h.payout;
			const net = h.payout - h.bet;
			say(g, `${s.name}: ${h.result.toLowerCase()}${net ? ` (${net > 0 ? '+' : ''}${net})` : ''}.`);
		}
	}
}

// ---------- adapter used by room.js ----------

export const blackjackGame = {
	name: 'blackjack',
	title: 'Blackjack',
	create: (room) => newBlackjack({ seats: room.seats, log: room.log }),
	live: roundLive,
	busy: (g, i) => g.bets[i] > 0 || (roundLive(g) && g.round.hands.some((h) => h.seat === i)),
	enter(g) {
		g.round = null;
		g.bets.fill(0);
	},
	exit(g) {
		g.bets.forEach((_, i) => refundBet(g, i));
		g.round = null;
	},
	leave(g, i) {
		say(g, `${g.seats[i].name} left the table.`);
		refundBet(g, i);
		if (roundLive(g) && g.round.turn >= 0 && g.round.hands[g.round.turn].seat === i) timeout(g);
	},
	removed(g, i) {
		g.bets[i] = 0;
		g.lastBets[i] = 0;
	},
	sittingOut(g, i) {
		refundBet(g, i);
	},
	turnKey: (g) => (roundLive(g) && g.round.turn >= 0 ? `${g.round.no}:${g.round.turn}:${g.round.hands[g.round.turn].cards.length}` : null),
	timeout,
	canDeal,
	deal: (g) => deal(g),
	autoDealReady: allBetsIn,
	autoDealMs: 1500,
	action(g, i, msg) {
		if (msg.move === 'bet') placeBet(g, i, msg.amount);
		else act(g, i, String(msg.move));
	},
	viewFor,
};

// What one seat may see: the dealer's hole card stays hidden while players act.
export function viewFor(g, viewer) {
	const r = g.round;
	const hidden = r && r.phase === 'playing';
	return {
		you: viewer,
		minBet: g.minBet,
		maxBet: g.maxBet,
		roundNo: g.roundNo,
		seats: g.seats.map((s, i) => s && { name: s.name, stack: s.stack, connected: s.connected, sittingOut: s.sittingOut, bet: g.bets[i] }),
		lastBet: g.lastBets[viewer] || 0,
		round: r && {
			phase: r.phase,
			turn: r.turn,
			dealer: hidden ? [r.dealer[0], null] : r.dealer.slice(),
			dealerTotal: hidden ? null : handTotal(r.dealer).total,
			hands: r.hands.map((h) => ({
				seat: h.seat,
				cards: h.cards.slice(),
				total: handTotal(h.cards).total,
				soft: handTotal(h.cards).soft,
				bet: h.bet,
				done: h.done,
				doubled: h.doubled,
				blackjack: isBlackjack(h.cards) && !h.split,
				result: h.result,
				payout: h.payout,
			})),
		},
		legal: legalMoves(g, viewer),
		log: g.log.slice(-40),
	};
}
