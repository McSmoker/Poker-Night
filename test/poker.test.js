// Rules tests. Run: gjs -m test/poker.test.js  (or open test/index.html in a browser)
import * as P from '../js/poker.js';

const results = [];
function test(name, fn) {
	try {
		fn();
		results.push([true, name]);
	} catch (e) {
		results.push([false, name, String(e) + '\n' + (e && e.stack ? e.stack : '')]);
	}
}
function eq(a, b, msg = '') {
	const sa = JSON.stringify(a);
	const sb = JSON.stringify(b);
	if (sa !== sb) throw new Error(`${msg} expected ${sb}, got ${sa}`);
}
function ok(v, msg = 'expected truthy') {
	if (!v) throw new Error(msg);
}
function throws(fn, msg = 'expected an error') {
	try {
		fn();
	} catch {
		return;
	}
	throw new Error(msg);
}

const C = (s) => s.split(' ').map(P.parseCard);
const score = (s) => P.bestHand(C(s)).score;

// Builds a deck so seats get the given holes and the board comes out as given.
// holes: {seatIndex: 'As Kd'}; deal goes left of the button, one card a round.
function rigged(g, holes, board) {
	const n = g.seats.length;
	const inHand = (s) => s && s.connected && !s.sittingOut && s.stack > 0;
	let button = g.button;
	for (let k = 1; k <= n; k++) {
		const i = (button + k) % n;
		if (inHand(g.seats[i])) {
			button = i;
			break;
		}
	}
	const order = [];
	for (let k = 1; k <= n; k++) {
		const i = (button + k) % n;
		if (inHand(g.seats[i])) order.push(i);
	}
	const want = [];
	for (let r = 0; r < 2; r++) for (const i of order) want.push(C(holes[i])[r]);
	const b = C(board);
	const used = new Set([...want, ...b]);
	const rest = [...Array(52).keys()].filter((c) => !used.has(c));
	const deck = [...want, rest.pop(), b[0], b[1], b[2], rest.pop(), b[3], rest.pop(), b[4], ...rest];
	return deck;
}

function table(stacks, opts = {}) {
	const g = P.newGame(opts);
	stacks.forEach((st, i) => {
		P.addPlayer(g, 'id' + i, 'P' + i);
		g.seats[i].stack = st;
	});
	return g;
}

// ---------- evaluator ----------

test('hand categories rank in order', () => {
	const hands = [
		'2c 5d 9h Js Kc 3d 7h', // high card
		'2c 2d 9h Js Kc 3d 7h', // pair
		'2c 2d 9h 9s Kc 3d 7h', // two pair
		'2c 2d 2h 9s Kc 3d 7h', // trips
		'4c 5d 6h 7s 8c Kd 2h', // straight
		'2h 5h 9h Jh Kh 3d 7c', // flush
		'2c 2d 2h 9s 9c 3d 7h', // full house
		'2c 2d 2h 2s Kc 3d 7h', // quads
		'5s 6s 7s 8s 9s 2d 2h', // straight flush
	].map(score);
	for (let i = 1; i < hands.length; i++) ok(P.compareScore(hands[i], hands[i - 1]) > 0, `hand ${i} should beat ${i - 1}`);
});

test('wheel is the lowest straight', () => {
	ok(P.compareScore(score('Ac 2d 3h 4s 5c Kd Kh'), score('2c 3d 4h 5s 6c Kd Kh')) < 0);
	eq(P.bestHand(C('Ac 2d 3h 4s 5c Kd 9h')).name, 'Straight, Five high');
});

test('kickers decide, exact ties tie', () => {
	ok(P.compareScore(score('Ac Ad Kh 7s 4c 3d 2h'), score('Ac Ad Qh 7s 4c 3d 2h')) > 0);
	eq(P.compareScore(score('Ac Ad Kh Qs Jc 3d 2h'), score('Ah As Kc Qd Jh 4d 2c')), 0);
});

test('best five ignores weaker cards', () => {
	eq(P.bestHand(C('Ah Kh Qh Jh Th 9h 8h')).name, 'Royal flush');
	eq(P.bestHand(C('Kc Kd Kh 2s 2c 2d 9h')).name, 'Full house, Kings over Twos');
});

// ---------- betting ----------

test('heads-up: button posts small blind and acts first preflop, last after', () => {
	const g = table([1000, 1000]);
	P.startHand(g, { deck: P.newDeck() });
	const h = g.hand;
	eq(h.sbSeat, g.button);
	eq(h.toAct, g.button);
	P.act(g, g.button, 'call');
	eq(h.toAct, h.bbSeat, 'big blind gets the option');
	ok(P.legalMoves(g, h.bbSeat).check);
	P.act(g, h.bbSeat, 'check');
	eq(h.phase, 'flop');
	eq(h.toAct, h.bbSeat, 'big blind acts first after the flop');
});

test('three-handed: under the gun first, folds end the hand', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: P.newDeck() });
	const h = g.hand;
	eq(g.button, 0);
	eq([h.sbSeat, h.bbSeat, h.toAct], [1, 2, 0]);
	P.act(g, 0, 'fold');
	P.act(g, 1, 'fold');
	eq(h.phase, 'done');
	eq(g.seats[2].stack, 1010);
	eq(g.seats[1].stack, 990);
	eq(h.showdown, false);
});

test('minimum raise is enforced and grows with raises', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: P.newDeck() });
	throws(() => P.act(g, 0, 'raise', 30));
	P.act(g, 0, 'raise', 60); // raise by 40
	eq(P.legalMoves(g, 1).raise.min, 100);
	throws(() => P.act(g, 1, 'raise', 90));
	P.act(g, 1, 'raise', 100);
});

test('a short all-in raise does not reopen raising', () => {
	const g = table([1000, 1000, 130]);
	P.startHand(g, { deck: P.newDeck() });
	P.act(g, 0, 'raise', 100);
	P.act(g, 1, 'fold');
	P.act(g, 2, 'raise', 130); // all-in, only 30 more: not a full raise
	const L = P.legalMoves(g, 0);
	eq(L.call, 30);
	eq(L.raise, null);
	P.act(g, 0, 'call');
	eq(g.hand.phase, 'done', 'both done betting, board runs out');
});

test('side pots go to the right players', () => {
	const g = table([100, 300, 1000]);
	// P0 best, P1 second, P2 worst.
	const deck = rigged(g, { 0: 'Ac Ad', 1: 'Kc Kd', 2: 'Qc Qd' }, '2h 7s 9c 3d 4h');
	P.startHand(g, { deck });
	P.act(g, 0, 'raise', 100);
	P.act(g, 1, 'raise', 300);
	P.act(g, 2, 'call');
	const h = g.hand;
	eq(h.phase, 'done');
	eq(h.board.length, 5);
	eq(g.seats[0].stack, 300, 'main pot 3x100');
	eq(g.seats[1].stack, 400, 'side pot 2x200');
	eq(g.seats[2].stack, 700);
	eq(h.results.map((r) => r.amount), [300, 400]);
});

test('split pot divides evenly, odd chip left of the button', () => {
	const g = table([1000, 1000, 1000], { sb: 15, bb: 20 });
	const deck = rigged(g, { 0: '2c 3d', 1: '2h 3s', 2: '4c 5c' }, 'Ah Kh Qs Jd Tc');
	P.startHand(g, { deck });
	P.act(g, 0, 'call');
	P.act(g, 1, 'fold'); // small blind folds 15: pot is 55
	P.act(g, 2, 'check');
	for (const st of ['flop', 'turn', 'river']) {
		eq(g.hand.phase, st);
		P.act(g, 2, 'check');
		P.act(g, 0, 'check');
	}
	eq(g.hand.phase, 'done');
	eq(g.hand.results[0].winners.length, 2, 'the board plays for both');
	// Button is seat 0, so seat 2 is the first winner to its left and gets the odd chip.
	eq(g.seats[2].stack, 1000 - 20 + 28);
	eq(g.seats[0].stack, 1000 - 20 + 27);
});

test('disconnected player is auto-folded on their turn', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: P.newDeck() });
	P.setConnected(g, 0, false);
	eq(g.seats[0].folded, true);
	eq(g.hand.toAct, 1);
	P.act(g, 1, 'call');
	ok(P.legalMoves(g, 2).check);
	eq(P.addPlayer(g, 'new-id', 'p0'), 0, 'rejoin by name gets the seat back');
	eq(g.seats[0].connected, true);
});

test('names are unique and the table fills up', () => {
	const g = P.newGame({ maxSeats: 2 });
	P.addPlayer(g, 'a', 'Sam');
	throws(() => P.addPlayer(g, 'b', 'sam'));
	P.addPlayer(g, 'b', 'Alex');
	throws(() => P.addPlayer(g, 'c', 'Jo'));
});

test('views hide other players cards until showdown', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: P.newDeck() });
	const v = P.viewFor(g, 1);
	eq(v.seats[1].hole.length, 2);
	ok(v.seats[1].hole.every((c) => c !== null));
	ok(v.seats[0].hole.every((c) => c === null));
	ok(v.seats[2].hole.every((c) => c === null));
	ok(!('deck' in v.hand), 'deck never leaves the host');
	ok(!JSON.stringify(v).includes('"deck"'));
});

test('folded hands stay hidden at showdown', () => {
	const g = table([1000, 1000, 1000]);
	P.startHand(g, { deck: P.newDeck() });
	P.act(g, 0, 'fold');
	P.act(g, 1, 'call');
	P.act(g, 2, 'check');
	for (let k = 0; k < 3; k++) {
		P.act(g, 1, 'check');
		P.act(g, 2, 'check');
	}
	const v = P.viewFor(g, 2);
	ok(v.hand.showdown);
	ok(v.seats[0].hole.every((c) => c === null), 'folded cards hidden');
	ok(v.seats[1].hole.every((c) => c !== null), 'showdown cards shown');
});

test('rebuy only when broke and out of the hand', () => {
	const g = table([1000, 1000]);
	throws(() => P.rebuy(g, 0));
	g.seats[0].stack = 0;
	P.rebuy(g, 0);
	eq(g.seats[0].stack, 1000);
});

test('random play keeps every chip (2000 hands)', () => {
	let seed = 12345;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const rand = (n) => Math.floor(rnd() * n);
	for (let t = 0; t < 20; t++) {
		const n = 2 + (t % 7);
		const stacks = Array.from({ length: n }, () => 20 + rand(2000));
		const g = table(stacks, { maxSeats: 8 });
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
				if (L.raise && r < 0.25) P.act(g, i, 'raise', L.raise.min + rand(L.raise.max - L.raise.min + 1));
				else if (r < 0.4 && !L.check) P.act(g, i, 'fold');
				else P.act(g, i, L.check ? 'check' : 'call');
				ok(++steps < 500, 'hand must end');
			}
			eq(P.totalChips(g), total, `chips conserved (table ${t}, hand ${hand})`);
			ok(g.seats.every((s) => !s || s.stack >= 0), 'no negative stacks');
		}
	}
});

// ---------- report ----------
let failed = 0;
const lines = [];
for (const [pass, name, err] of results) {
	lines.push(`${pass ? 'ok  ' : 'FAIL'} ${name}`);
	if (!pass) {
		failed++;
		lines.push('     ' + err.split('\n').join('\n     '));
	}
}
lines.push(`${results.length - failed}/${results.length} passed`);
const out = lines.join('\n');
if (globalThis.document) {
	document.body.textContent = '';
	const pre = document.createElement('pre');
	pre.textContent = out;
	document.body.append(pre);
} else {
	print(out);
	if (failed) {
		const System = (await import('system')).default;
		System.exit(1);
	}
}
