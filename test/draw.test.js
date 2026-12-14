// Five Card Draw and Blackjack Duel tests. Run: gjs -m test/draw.test.js
import * as P from '../js/poker.js';
import * as R from '../js/room.js';
import * as Bar from '../js/bar.js';
import { DRAW } from '../js/draw.js';
import { total, newDuel, startHand as bjStart, act as bjAct, viewFor as bjView, blackjackGame } from '../js/blackjack.js';
import { drawPick } from '../js/bot.js';
import { test, eq, ok, throws, report } from './harness.js';

const C = (s) => s.split(' ').map(P.parseCard);
// A deck that deals these cards first, then the rest in order.
const deck = (s) => {
	const want = C(s);
	return [...want, ...[...Array(52).keys()].filter((c) => !want.includes(c))];
};

function drawTable(stacks) {
	const g = P.newGame({ rules: DRAW, sb: 10, bb: 20 });
	stacks.forEach((st, i) => {
		P.addPlayer(g, 'id' + i, 'P' + i);
		g.seats[i].stack = st;
	});
	return g;
}
const chips = (g) => g.seats.reduce((t, s) => t + (s ? s.stack + (P.handLive(g) ? s.total : 0) : 0), 0);
const callAround = (g) => {
	while (P.handLive(g) && g.hand.betting !== false) {
		const L = P.legalMoves(g, g.hand.toAct);
		P.act(g, g.hand.toAct, L.check ? 'check' : 'call');
	}
};

// ---------- Five Card Draw ----------

test('Draw: blinds, five cards each, all face down', () => {
	const g = drawTable([1000, 1000, 1000]);
	P.startHand(g);
	for (const s of g.seats.filter(Boolean)) eq([s.hole.length, s.up.filter(Boolean).length], [5, 0]);
	eq(g.hand.phase, 'before the draw');
	const v = P.viewFor(g, 0);
	ok(v.seats[1].hole.every((c) => c == null), "you don't see their cards");
});

test('Draw: betting, then everyone draws in turn, then a last round and the showdown', () => {
	const g = drawTable([1000, 1000, 1000]);
	P.startHand(g);
	const total0 = chips(g);
	callAround(g);
	eq(g.hand.phase, 'the draw');
	eq(P.legalMoves(g, g.hand.toAct), null, 'no betting during the draw');
	const first = g.hand.toAct;
	eq(first, P.nextSeat(g, g.button, (s) => !!s), 'the player left of the button draws first');
	throws(() => DRAW.action(g, first, { move: 'draw', cards: [0, 1, 2, 3] }), 'at most three');
	throws(() => DRAW.action(g, (first + 1) % 3, { move: 'draw', cards: [] }), 'not your turn');
	const before = g.seats[first].hole.slice();
	DRAW.action(g, first, { move: 'draw', cards: [0, 4] });
	const after = g.seats[first].hole;
	ok(after[0] !== before[0] && after[4] !== before[4] && after[1] === before[1], 'swapped two');
	DRAW.action(g, g.hand.toAct, { move: 'draw', cards: [] });
	DRAW.action(g, g.hand.toAct, { move: 'draw', cards: [1, 2, 3] });
	eq(g.hand.phase, 'after the draw');
	ok(P.legalMoves(g, g.hand.toAct), 'betting again');
	callAround(g);
	eq(g.hand.phase, 'done');
	ok(g.hand.showdown);
	eq(chips(g), total0);
});

test('Draw: the best five cards win, a tie splits', () => {
	const g = drawTable([1000, 1000]);
	// Heads-up the button is the small blind; cards go out one at a time starting left of the button.
	P.startHand(g, { deck: deck('2c Ah 2d Ad 5h Kh 5s Ks 9c Qc') });
	callAround(g);
	DRAW.action(g, g.hand.toAct, { move: 'draw', cards: [] });
	DRAW.action(g, g.hand.toAct, { move: 'draw', cards: [] });
	callAround(g);
	const w = g.hand.results[0].winners;
	eq(w.length, 1);
	eq(g.seats[w[0]].best.name.startsWith('Two pair, Aces'), true, g.seats[w[0]].best.name);
});

test('Draw: someone who leaves during the draw stands pat', () => {
	const g = drawTable([1000, 1000, 1000]);
	P.startHand(g);
	callAround(g);
	const i = g.hand.toAct;
	const hole = g.seats[i].hole.slice();
	P.setConnected(g, i, false);
	eq(g.seats[i].hole, hole);
	ok(g.hand.toAct !== i);
});

test('Draw: at the room, six seats, and a bot plays whole hands', () => {
	const r = R.newRoom();
	eq(R.table(r, 'draw').max, 6);
	eq(R.table(r, 'bj').max, 6);
	eq(drawPick(C('Ah Ad 7c 4s 2h')), [2, 3, 4]);
	eq(drawPick(C('2h 5h 9h Jh Kc')), [4]);
	eq(drawPick(C('2h 3d 4c 5s 6h')), []);
	eq(drawPick(C('Ah Kd 7c 4s 2h')), [2, 3, 4]);
});

// ---------- Blackjack Duel ----------

test('Blackjack: totals count aces as 1 or 11', () => {
	eq(total(C('Ah Kd')), 21);
	eq(total(C('Ah Ad 9c')), 21);
	eq(total(C('Ah 5d Kc')), 16);
	eq(total(C('Qh Jd 5c')), 25);
});

function duel(stacks = [1000, 1000]) {
	const g = newDuel();
	stacks.forEach((st, i) => (g.seats[i] = { id: 'p' + i, name: 'P' + i, stack: st, connected: true }));
	return g;
}
// Both check through a betting round.
const checks = (g) => {
	while (g.hand.phase === 'bet' || g.hand.phase === 'last bet') bjAct(g, g.hand.toAct, 'check');
};

test('Blackjack: both bet, two cards each, the first face down', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd') });
	eq([g.seats[0].stack, g.seats[1].stack], [950, 950]);
	eq(g.seats[0].up, [false, true]);
	const v = bjView(g, 1);
	eq(v.seats[0].hole, [null, P.parseCard('5h')]);
	eq(v.seats[1].total, 17);
	eq(v.seats[0].total, null, "you don't see their total");
	eq(v.seats[0].showing, 5);
});

test('Blackjack: turns go back and forth; bust loses at once', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd 8s 2c') });
	checks(g);
	const a = g.hand.toAct;
	eq(a, 0);
	throws(() => bjAct(g, 1, 'hit'), 'not their turn');
	bjAct(g, 0, 'hit'); // 9 5 8 = 22
	eq(g.hand.phase, 'done');
	eq(g.hand.results[0].winners, [1]);
	eq([g.seats[0].stack, g.seats[1].stack], [950, 1050]);
});

test('Blackjack: once one stands the other plays alone; closest to 21 wins; a tie pushes', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd 4s 2c') });
	checks(g);
	bjAct(g, 0, 'stand'); // 14
	eq(g.hand.toAct, 1);
	bjAct(g, 1, 'stand'); // 17
	eq(g.hand.phase, 'last bet');
	checks(g);
	eq(g.hand.results[0].winners, [1]);
	const h = duel();
	bjStart(h, { deck: deck('9c 7d 8h Kd') }); // 17 and 17
	checks(h);
	bjAct(h, h.hand.toAct, 'stand');
	bjAct(h, h.hand.toAct, 'stand');
	checks(h);
	ok(h.hand.results[0].push);
	eq([h.seats[0].stack, h.seats[1].stack], [1000, 1000]);
});

test('Blackjack: a bust is forgotten next hand, so a later win shows the total', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd 8s') });
	checks(g);
	bjAct(g, 0, 'hit'); // P0 busts with 22
	eq(g.seats[0].best, 'Bust');
	bjStart(g, { deck: deck('7d 9c Kd 5h') }); // P1 first: P0 has 17, P1 has 14
	checks(g);
	bjAct(g, 1, 'stand');
	bjAct(g, 0, 'stand');
	checks(g);
	eq(g.hand.results[0].winners, [0]);
	eq(g.hand.results[0].hand, '17');
	eq(g.seats[0].best, '17');
});

test('Blackjack: a raise after the deal is called, then hits are still allowed', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd 4s') });
	eq(g.hand.phase, 'bet');
	eq(bjView(g, 0).legal, { check: true, raise: 50 });
	bjAct(g, 0, 'raise');
	eq(bjView(g, 1).legal, { call: 50, fold: true });
	throws(() => bjAct(g, 1, 'raise'), 'one raise a round');
	bjAct(g, 1, 'call');
	eq(g.hand.phase, 'play');
	eq([g.seats[0].stack, g.seats[1].stack], [900, 900]);
	bjAct(g, 0, 'hit'); // 9 5 4 = 18
	eq(g.seats[0].hole.length, 3);
});

test('Blackjack: folding to a raise gives the pot away without showing the cards', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd') });
	bjAct(g, 0, 'check');
	bjAct(g, 1, 'raise');
	bjAct(g, 0, 'fold');
	eq(g.hand.phase, 'done');
	eq(g.hand.results[0].winners, [1]);
	eq(g.hand.results[0].hand, 'P0 folds');
	eq([g.seats[0].stack, g.seats[1].stack], [950, 1050]);
	eq(bjView(g, 0).seats[1].hole[0], null, 'their face-down card stays hidden');
	eq(blackjackGame.called(g, 1), 50, 'only the matched part washes');
});

test('Blackjack: a last betting round once both stand, then the showdown', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd') }); // 14 and 17
	checks(g);
	bjAct(g, 0, 'stand');
	bjAct(g, 1, 'stand');
	eq(g.hand.phase, 'last bet');
	bjAct(g, 0, 'check');
	bjAct(g, 1, 'raise');
	bjAct(g, 0, 'call');
	eq(g.hand.results[0].winners, [1]);
	eq([g.seats[0].stack, g.seats[1].stack], [900, 1100]);
});

test('Blackjack: a dealt 21 can only stand, and the raise is cut to the shorter stack', () => {
	const g = duel([1000, 70]);
	bjStart(g, { deck: deck('Ac 7d Kh 5d') });
	eq(bjView(g, 0).legal.raise, 20);
	checks(g);
	eq(bjView(g, 0).legal, { hit: false, stand: true });
	throws(() => bjAct(g, 0, 'hit'), '21 stands');
});

test('Blackjack: who goes first swaps every hand', () => {
	const g = duel();
	bjStart(g, { deck: deck('9c 7d 5h Kd') });
	eq(g.hand.toAct, 0);
	while (g.hand.phase !== 'done') bjAct(g, g.hand.toAct, g.hand.phase === 'play' ? 'stand' : 'check');
	bjStart(g, { deck: deck('9c 7d 5h Kd') });
	eq(g.hand.toAct, 1);
});

test('Blackjack, three players: the turn goes round, a stood seat is skipped, a bust plays on', () => {
	const g = duel([1000, 1000, 1000]);
	// Seat order deal: P0 9c 5h, P1 7d Kd, P2 6s 4c; then hits 8s (P0 busts) and 2c (P2).
	bjStart(g, { deck: deck('9c 7d 6s 5h Kd 4c 8s 2c') });
	eq([0, 1, 2].map((i) => g.seats[i].stack), [950, 950, 950]);
	checks(g);
	eq(g.hand.toAct, 0);
	bjAct(g, 0, 'hit'); // 22: out, but two are left
	eq(g.hand.phase, 'play');
	eq(bjView(g, 2).seats[0].hole[0], P.parseCard('9c'), 'a bust turns the cards up');
	eq(g.hand.toAct, 1);
	bjAct(g, 1, 'stand'); // 17
	eq(g.hand.toAct, 2);
	bjAct(g, 2, 'hit'); // 12
	eq(g.hand.toAct, 2, 'P1 stood, so P2 goes again');
	bjAct(g, 2, 'stand');
	eq(g.hand.phase, 'last bet');
	checks(g);
	eq(g.hand.results[0].winners, [1]);
	eq([0, 1, 2].map((i) => g.seats[i].stack), [950, 1100, 950]);
});

test('Blackjack, three players: a raise is called by one and folded by the other', () => {
	const g = duel([1000, 1000, 1000]);
	bjStart(g, { deck: deck('9c 7d 6s 5h Kd 4c') });
	bjAct(g, 0, 'raise');
	eq(bjView(g, 1).legal, { call: 50, fold: true });
	bjAct(g, 1, 'fold');
	eq(g.hand.phase, 'bet');
	bjAct(g, 2, 'call');
	eq(g.hand.phase, 'play');
	eq(g.hand.toAct, 0);
	bjAct(g, 0, 'stand');
	eq(g.hand.toAct, 2, 'the folded seat is skipped');
	bjAct(g, 2, 'stand');
	checks(g);
	eq(g.hand.results[0].winners, [0]); // 14 beats 10
	eq([0, 1, 2].map((i) => g.seats[i].stack), [1150, 950, 900]);
});

test('Blackjack, three players: two tie for the best and split; everyone tied is a push', () => {
	const g = duel([1000, 1000, 1000]);
	bjStart(g, { deck: deck('9c 7d 6s 8h Kd 4c') }); // 17, 17, 10
	checks(g);
	for (let k = 0; k < 3; k++) bjAct(g, g.hand.toAct, 'stand');
	checks(g);
	eq(g.hand.results[0].winners, [0, 1]);
	ok(!g.hand.results[0].push);
	eq([0, 1, 2].map((i) => g.seats[i].stack), [1025, 1025, 950]);
	const h = duel([1000, 1000, 1000]);
	bjStart(h, { deck: deck('9c 7d 8s 8h Kd 9d') }); // 17 each
	checks(h);
	for (let k = 0; k < 3; k++) bjAct(h, h.hand.toAct, 'stand');
	checks(h);
	ok(h.hand.results[0].push);
	eq([0, 1, 2].map((i) => h.seats[i].stack), [1000, 1000, 1000]);
});

test('Blackjack: who goes first moves round all six seats', () => {
	const g = duel([1000, 1000, 1000, 1000, 1000, 1000]);
	const firsts = [];
	for (let k = 0; k < 7; k++) {
		bjStart(g);
		firsts.push(g.hand.toAct);
		while (g.hand.phase !== 'done') bjAct(g, g.hand.toAct, g.hand.phase === 'play' ? 'stand' : 'check');
	}
	eq(firsts, [0, 1, 2, 3, 4, 5, 0]);
});

// ---------- the Hustle cards at the new tables ----------

function roomAt(game, n) {
	const r = R.newRoom();
	for (let i = 0; i < n; i++) R.addPlayer(r, 'id' + i, 'P' + i);
	for (let i = 0; i < n; i++) R.sit(r, i, game);
	R.deal(r, game);
	return [r, R.table(r, game)];
}

test('Hustle cards work at Five Card Draw: peek, mulligan, sleeve', () => {
	const [r, t] = roomAt('draw', 3);
	const i = t.g.hand.toAct;
	const s = r.seats[i];
	Object.assign(Bar.cardsOf(s), { peek: 1, mull: 1, sleeve: 1 });
	const H = Bar.hustleFor(t, i);
	ok(H && H.peek && H.mull && H.sleeve, JSON.stringify(H));
	R.request(r, i, { t: 'peek', table: 'draw', seat: H.peek[0] });
	const v = R.viewFor(r, i);
	eq(v.seats[H.peek[0]].hole.filter((c) => c != null).length, 1, 'one of their cards shows');
	const old = s.hole[0];
	R.request(r, i, { t: 'mulligan', table: 'draw', card: 0 });
	ok(s.hole[0] !== old);
});

test('Hustle cards work at Blackjack Duel: peek at the hole card, sleeve an ace', () => {
	const [r, t] = roomAt('bj', 2);
	if (t.g.hand.phase === 'done') return; // a dealt blackjack: nothing to play
	const i = t.g.hand.toAct;
	const o = i === 0 ? 1 : 0;
	const s = r.seats[i];
	Object.assign(Bar.cardsOf(s), { peek: 1, mull: 1, sleeve: 1 });
	const H = Bar.hustleFor(t, i);
	ok(H && H.peek && H.mull, JSON.stringify(H));
	R.request(r, i, { t: 'peek', table: 'bj', seat: o });
	eq(R.viewFor(r, i).seats[o].hole[0], r.seats[o].hole[0], 'their face-down card shows');
	r.rand = (n) => n - 1; // the dealer doesn't notice
	if (Bar.hustleFor(t, i) && Bar.hustleFor(t, i).sleeve) {
		R.request(r, i, { t: 'sleeve', table: 'bj', card: 0 });
		eq(r.seats[i].hole[0] >> 2, 12, 'an ace');
	}
});

test('a caught sleeve at Blackjack Duel gives the hand to the other player', () => {
	const [r, t] = roomAt('bj', 2);
	if (t.g.hand.phase === 'done') return;
	const i = t.g.hand.toAct;
	if (P.rankOf(r.seats[i].hole[0]) === 12) return;
	Bar.cardsOf(r.seats[i]).sleeve = 1;
	r.rand = () => 0; // caught
	R.request(r, i, { t: 'sleeve', table: 'bj', card: 0 });
	eq(t.g.hand.phase, 'done');
	ok(!t.g.hand.results[0].winners.includes(i));
	ok(r.seats[i].jailUntil > Date.now());
});

test('Blackjack at the room: the stakes and every chip stay, with five at the table', () => {
	const [r, t] = roomAt('bj', 5);
	const sum = () => r.seats.reduce((a, s, i) => a + (s ? s.stack + R.inPlay(r, i) : 0), 0);
	const before = sum();
	eq(blackjackGame.stakes(t.g), 'bet 50');
	for (let k = 0; k < 20; k++) {
		while (t.G.live(t.g)) {
			const L = t.G.viewFor(t.g, t.g.hand.toAct).legal;
			const move = L.stand ? (k % 2 && L.hit ? 'hit' : 'stand') : L.call ? (k % 3 ? 'call' : 'fold') : k % 4 ? 'raise' : 'check';
			R.request(r, t.g.hand.toAct, { t: 'game', table: 'bj', move });
		}
		R.tidy(r);
		eq(sum(), before);
		if (!t.G.canDeal(t.g)) break;
		R.deal(r, 'bj');
	}
});

await report();
