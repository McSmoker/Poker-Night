// Seven Card Stud tests. Run: gjs -m test/stud.test.js
import * as P from '../js/poker.js';
import { STUD, showingScore } from '../js/stud.js';
import { test, eq, ok, throws, report } from './harness.js';

const C = (s) => s.split(' ').map(P.parseCard);

function table(stacks) {
	const g = P.newGame({ rules: STUD, sb: 10, bb: 20 });
	stacks.forEach((st, i) => {
		P.addPlayer(g, 'id' + i, 'P' + i);
		g.seats[i].stack = st;
	});
	return g;
}

// hands: one 7-card string per seat, in deal order (down down up up up up down).
// Cards go out in seat order, one round at a time, no burns.
function rigged(hands) {
	const cs = hands.map(C);
	const want = [];
	for (let k = 0; k < 7; k++) for (const h of cs) want.push(h[k]);
	const used = new Set(want);
	return [...want, ...[...Array(52).keys()].filter((c) => !used.has(c))];
}

// Everyone checks or calls until the hand is over.
function passive(g) {
	let steps = 0;
	while (P.handLive(g)) {
		const i = g.hand.toAct;
		const L = P.legalMoves(g, i);
		P.act(g, i, L.check ? 'check' : 'call');
		ok(++steps < 200);
	}
}

test('antes, the lowest card brings it in, the next player acts', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: rigged(['Ac Ad 9h 2c 3c 4c 5c', 'Kc Kd 2d 2h 3h 4h 5h', 'Qc Qd 7s 2s 3s 4s 5s']) });
	const h = g.hand;
	eq(h.bringIn, 1, '2d is the lowest card showing');
	eq(g.seats[1].bet, 10);
	eq(g.seats.filter(Boolean).map((s) => s.total), [5, 15, 5]);
	eq(h.toAct, 2, 'left of the bring-in acts first');
	const L = P.legalMoves(g, 2);
	eq(L.call, 10);
	eq(L.raise.min, 20, 'completing to 20 is the smallest raise');
});

test('suits break a tie for the bring-in: clubs are lowest', () => {
	const g = table([1000, 1000]);
	P.startHand(g, { deck: rigged(['Ac Ad 4d 2c 3c 4c 5c', 'Kc Kd 4c 2h 3h 4h 5h']) });
	eq(g.hand.bringIn, 1);
});

test('if everyone calls the bring-in, the bring-in does not act again', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: rigged(['Ac Ad 9h 2c 3c 4c 5c', 'Kc Kd 2d 2h 3h 4h 5h', 'Qc Qd 7s 2s 3s 4s 5s']) });
	P.act(g, 2, 'call');
	P.act(g, 0, 'call');
	eq(g.hand.phase, '4th street');
});

test('the best hand showing acts first on later streets', () => {
	const g = table([1000, 1000, 1000]);
	// 4th street: seat 0 shows 9h 2c, seat 1 shows 2d 2h (a pair), seat 2 shows 7s Kh.
	P.startHand(g, { deck: rigged(['Ac Ad 9h 2c 3c 4c 5c', 'Kc Kd 2d 2h 3h 4h 5h', 'Qc Qd 7s Ks 3s 4s 5s']) });
	P.act(g, 2, 'call');
	P.act(g, 0, 'call');
	eq(g.hand.toAct, 1, 'the pair of twos speaks first');
	ok(P.legalMoves(g, 1).check);
	ok(P.legalMoves(g, 1).isBet, 'a fresh round starts with a bet');
});

test('a full hand plays out and the best seven-card hand wins', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: rigged(['Ac Ad 9h 2c 3c Ah 5c', 'Kc Kh 2d 2h 3h 4h 5h', 'Qc Qd 7s Ks 3s 4s 5d']) });
	passive(g);
	const h = g.hand;
	eq(h.phase, 'done');
	ok(h.showdown);
	ok(g.seats.filter(Boolean).every((s) => s.hole.length === 7));
	eq(h.results[0].winners, [1], 'heart flush beats trip aces');
	eq(g.seats[1].best.name, 'Flush, King high');
	eq(P.totalChips(g), 3000);
});

test('views show face-up cards to everyone and face-down cards only to the owner', () => {
	const g = table([1000, 1000]);
	P.startHand(g, { deck: rigged(['Ac Ad 9h 2c 3c 4c 5c', 'Kc Kd 2d 2h 3h 4h 5h']) });
	const v = P.viewFor(g, 0);
	eq(v.seats[1].hole, [null, null, P.parseCard('2d')]);
	eq(v.seats[0].hole, C('Ac Ad 9h'));
	eq(v.seats[0].up, [false, false, true]);
	eq(v.variant, 'stud');
});

test('eight players: a shared card in the middle when the deck runs short', () => {
	const g = table(Array(8).fill(1000));
	P.startHand(g, { deck: P.newDeck() });
	passive(g);
	const h = g.hand;
	eq(h.board.length, 1, 'one community card on 7th street');
	ok(g.seats.every((s) => s.hole.length === 6));
	eq(P.totalChips(g), 8000);
});

test('a Double Round doubles the ante and the bring-in', () => {
	const g = table([1000, 1000]);
	g.mult = 2;
	P.startHand(g, { deck: rigged(['Ac Ad 9h 2c 3c 4c 5c', 'Kc Kd 2d 2h 3h 4h 5h']) });
	eq(g.seats[1].total, 30, 'ante 10 + bring-in 20');
	eq(g.seats[0].total, 10);
	eq(P.legalMoves(g, 0).raise.min, 40);
});

test('showing scores rank pairs above high cards', () => {
	ok(P.compareScore(showingScore(C('2c 2d')), showingScore(C('Ac Kd'))) > 0);
	ok(P.compareScore(showingScore(C('3c 3d 4h 4s')), showingScore(C('Ac Ad Kh Qs'))) > 0);
});

test('random play keeps every chip (1000 hands)', () => {
	let seed = 777;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const rand = (n) => Math.floor(rnd() * n);
	for (let t = 0; t < 10; t++) {
		const n = 2 + (t % 7);
		const stacks = Array.from({ length: n }, () => 1 + rand(1500));
		const g = table(stacks);
		let total = stacks.reduce((a, b) => a + b, 0);
		for (let hand = 0; hand < 100; hand++) {
			for (let i = 0; i < 8; i++) if (g.seats[i] && g.seats[i].stack === 0) {
				P.rebuy(g, i);
				total += g.startStack;
			}
			P.startHand(g, { rand });
			let steps = 0;
			while (P.handLive(g)) {
				const i = g.hand.toAct;
				const L = P.legalMoves(g, i);
				ok(L, 'someone must be able to act');
				const r = rnd();
				if (L.raise && r < 0.2) P.act(g, i, 'raise', L.raise.min + rand(L.raise.max - L.raise.min + 1));
				else if (r < 0.3 && !L.check) P.act(g, i, 'fold');
				else P.act(g, i, L.check ? 'check' : 'call');
				ok(++steps < 500, 'hand must end');
			}
			eq(P.totalChips(g), total, `chips conserved (table ${t}, hand ${hand})`);
			ok(g.seats.every((s) => !s || s.stack >= 0), 'no negative stacks');
		}
	}
});

await report();
