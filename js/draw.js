// No-limit Five Card Draw, for 2 to 6 players. Betting, side pots and the showdown come from
// poker.js; this file deals and runs the draw. No DOM, no network.
//
// Blinds 10/20 and a moving button, like Hold'em. Everyone gets five cards face down. A betting
// round, then the draw: going round from the button's left, everyone still in swaps up to three
// of their cards for new ones (or stands pat). Then a last betting round and the showdown: the
// best five cards win, ties split the pot.
import { pokerAdapter, post, draw, say, nextSeat, advance, handLive } from './poker.js';

export const SEATS = 6;
export const MAX_SWAP = 3;
const live = (s) => !!s && s.inHand && !s.folded;
const inHand = (s) => !!s && s.inHand;

// The draw is a step without betting: legalMoves() gives nothing while `betting` is false.
function nextDrawer(g, from) {
	const h = g.hand;
	return nextSeat(g, from, (s, i) => live(s) && !h.drawn.includes(i));
}

// Seat i swaps the cards at `ks` (positions 0-4; none means standing pat).
export function swap(g, i, ks) {
	const h = g.hand;
	if (!handLive(g) || h.phase !== 'the draw' || h.toAct !== i) throw new Error("It's not your turn to draw.");
	const list = [...new Set((Array.isArray(ks) ? ks : []).map(Number))];
	if (list.length > MAX_SWAP) throw new Error(`Swap at most ${MAX_SWAP} cards.`);
	if (list.some((k) => !Number.isInteger(k) || k < 0 || k > 4)) throw new Error('Pick your own cards to swap.');
	const s = g.seats[i];
	for (const k of list) s.hole[k] = draw(g);
	h.drawn.push(i);
	h.swaps[i] = list.length;
	say(g, list.length ? `${s.name} draws ${list.length}.` : `${s.name} stands pat.`);
	moveOn(g, i);
}

// After seat i drew: the next player still to draw, someone away stands pat, or the last bets.
function moveOn(g, i) {
	const h = g.hand;
	let next = nextDrawer(g, i);
	while (next >= 0 && !g.seats[next].connected) {
		h.drawn.push(next);
		h.swaps[next] = 0;
		say(g, `${g.seats[next].name} stands pat.`);
		next = nextDrawer(g, next);
	}
	if (next >= 0) {
		h.toAct = next;
		return;
	}
	h.betting = true;
	h.phase = 'after the draw';
	h.toAct = g.button; // advance() starts looking just after the button
	advance(g);
}

export const DRAW = {
	name: 'draw',
	title: 'Draw',
	deal(g) {
		const h = g.hand;
		const players = g.seats.filter(inHand).length;
		g.button = nextSeat(g, g.button, inHand);
		h.sbSeat = players === 2 ? g.button : nextSeat(g, g.button, inHand);
		h.bbSeat = nextSeat(g, h.sbSeat, inHand);
		h.phase = 'before the draw';
		h.currentBet = g.bb * g.mult;
		post(g, h.sbSeat, g.sb * g.mult, 'small blind');
		post(g, h.bbSeat, g.bb * g.mult, 'big blind');
		for (let round = 0; round < 5; round++) {
			let i = g.button;
			for (let k = 0; k < players; k++) {
				i = nextSeat(g, i, inHand);
				g.seats[i].hole.push(draw(g));
				g.seats[i].up.push(false);
			}
		}
		h.drawn = [];
		h.swaps = {};
		h.toAct = h.bbSeat;
	},
	// After the first betting round comes the draw; after the second, the showdown.
	nextStreet(g) {
		const h = g.hand;
		if (h.phase !== 'before the draw') return false;
		h.phase = 'the draw';
		h.betting = false;
		say(g, 'The draw: swap up to three cards.');
		moveOn(g, g.button); // the first player left of the button draws first
		return 'wait';
	},
	// Moves that aren't bets: the draw.
	action(g, i, msg) {
		if (msg.move !== 'draw') return false;
		swap(g, i, msg.cards);
		return true;
	},
	away(g, i) {
		swap(g, i, []);
	},
	// What the draw adds to a player's view: how many each player swapped, and your draw.
	view(g, i, v) {
		const h = g.hand;
		if (!h) return v;
		v.hand.swaps = { ...(h.swaps || {}) };
		if (handLive(g) && h.phase === 'the draw' && h.toAct === i) v.legal = { draw: { max: MAX_SWAP } };
		return v;
	},
};

export const drawGame = pokerAdapter('draw', 'Five Card Draw', DRAW, { max: SEATS });
