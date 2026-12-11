// No-limit Seven Card Stud. Betting, side pots and the showdown come from poker.js;
// this file deals the cards and decides who acts first. No DOM, no network.
//
// Everyone antes. Each player gets two cards face down and one face up; the lowest
// card showing must open with the bring-in. Then four more cards one at a time
// (4th to 6th street face up, 7th face down), a betting round after each, and the
// best hand showing acts first. Best five of your seven wins.
import { pokerAdapter, post, draw, say, cardName, rankOf, RANKS } from './poker.js';

export const ANTE = 5;
export const BRING_IN = 10;
const NAMES = ['3rd street', '4th street', '5th street', '6th street', '7th street'];
const RANK_PLURAL = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];

const inHand = (s) => !!s && s.inHand;
const live = (s) => !!s && s.inHand && !s.folded;

// Score of the face-up cards only (one to four of them): quads, trips, two pair,
// pair, high cards. Compared like eval5 scores.
export function showingScore(cards) {
	const counts = new Map();
	for (const c of cards) counts.set(rankOf(c), (counts.get(rankOf(c)) || 0) + 1);
	const groups = [...counts.entries()].map(([r, n]) => [n, r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
	const ranks = groups.map((x) => x[1]);
	const top = groups[0][0];
	let cat = 0;
	if (top === 4) cat = 7;
	else if (top === 3) cat = 3;
	else if (top === 2 && groups[1] && groups[1][0] === 2) cat = 2;
	else if (top === 2) cat = 1;
	return [cat, ...ranks];
}

function showingName(cards) {
	const [cat, a, b] = showingScore(cards);
	if (cat === 7) return `four ${RANK_PLURAL[a]}`;
	if (cat === 3) return `three ${RANK_PLURAL[a]}`;
	if (cat === 2) return `${RANK_PLURAL[a]} and ${RANK_PLURAL[b]}`;
	if (cat === 1) return `a pair of ${RANK_PLURAL[a]}`;
	return `${RANKS[a] === 'T' ? '10' : RANKS[a]} high`;
}

const upCards = (s) => s.hole.filter((c, k) => s.up[k]);

function compare(a, b) {
	for (let k = 0; k < Math.max(a.length, b.length); k++) {
		const d = (a[k] ?? -1) - (b[k] ?? -1);
		if (d) return d;
	}
	return 0;
}

function dealCard(g, i, up) {
	const s = g.seats[i];
	s.hole.push(draw(g));
	s.up.push(up);
}

// Seats in the hand, in seat order.
const order = (g, pred) => g.seats.map((s, i) => i).filter((i) => pred(g.seats[i]));

export const STUD = {
	name: 'stud',
	title: 'Stud',
	deal(g) {
		const h = g.hand;
		h.street = 0;
		h.phase = NAMES[0];
		h.board = [];
		const ante = ANTE * g.mult;
		for (const i of order(g, inHand)) {
			const s = g.seats[i];
			const amt = Math.min(ante, s.stack);
			s.stack -= amt;
			s.total += amt; // dead money: in the pot, not part of the bet to call
			if (s.stack === 0) s.allIn = true;
		}
		say(g, `Everyone antes ${ante}.`);
		for (let round = 0; round < 3; round++) for (const i of order(g, inHand)) dealCard(g, i, round === 2);
		// Lowest card showing brings it in; suits break ties (clubs lowest), so the lowest card number.
		let low = -1;
		for (const i of order(g, inHand)) if (low < 0 || g.seats[i].hole[2] < g.seats[low].hole[2]) low = i;
		h.bringIn = low;
		g.button = low; // the odd chip of a split pot goes left of here
		const s = g.seats[low];
		say(g, `${s.name} shows the lowest card, ${cardName(s.hole[2])}.`);
		if (s.stack > 0) post(g, low, BRING_IN * g.mult, 'the bring-in');
		s.acted = true; // a forced bet: if everyone just calls, the round is over
		h.currentBet = Math.max(0, ...g.seats.map((x) => (x ? x.bet : 0)));
		h.minRaise = BRING_IN * g.mult; // completing to a full bet (2 × bring-in) is the smallest raise
		h.toAct = low;
	},
	nextStreet(g) {
		const h = g.hand;
		if (h.street === 4) return false;
		h.street++;
		h.phase = NAMES[h.street];
		const players = order(g, live);
		const last = h.street === 4;
		// With many players the deck can run out on 7th street: one shared card goes face up in the middle.
		if (last && h.deck.length - h.ptr < players.length) {
			h.board.push(draw(g));
			say(g, `Not enough cards for everyone: ${cardName(h.board[0])} goes in the middle for all.`);
		} else for (const i of players) dealCard(g, i, !last);
		// The best hand showing acts first; ties go to the lower seat.
		let best = -1;
		let bestScore = null;
		for (const i of players) {
			const sc = showingScore(upCards(g.seats[i]));
			if (best < 0 || compare(sc, bestScore) > 0) {
				best = i;
				bestScore = sc;
			}
		}
		if (!last) say(g, `${h.phase}: ${g.seats[best].name} shows ${showingName(upCards(g.seats[best]))} and acts first.`);
		else say(g, `${h.phase}, the last card, face down.`);
		h.toAct = (best - 1 + g.seats.length) % g.seats.length; // advance() starts looking just after this
		return true;
	},
};

export const studGame = pokerAdapter('stud', 'Seven Card Stud', STUD, { sb: BRING_IN, bb: 2 * BRING_IN });
