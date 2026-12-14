// Bot tests: it only plays legal moves and uses the broke menu. Run: gjs -m test/bot.test.js
import * as R from '../js/room.js';
import { decide, equity, isBot, blackjack } from '../js/bot.js';
import { parseCard } from '../js/poker.js';
import { test, eq, ok, report } from './harness.js';
const ALL = ['poker', 'stud', 'draw', 'bj', 'dice']; // Hold'em is off the floor, but its table is handy for tests

function bots(n, game) {
	const r = R.newRoom({ tables: ALL });
	for (let i = 0; i < n; i++) {
		R.addPlayer(r, 'bot:' + i, 'Bot ' + i);
		if (game) R.sit(r, i, game);
	}
	return r;
}

// Plays whole hands at one table with bots only, as the host would.
function play(r, hands) {
	const mems = r.seats.map(() => ({ placed: true }));
	const t = r.tables.find((x) => R.seated(x).length);
	const { G, g } = t;
	for (let h = 0; h < hands; h++) {
		R.tidy(r);
		if (!G.canDeal(g)) break;
		R.deal(r, t.id);
		for (let steps = 0; G.live(g); steps++) {
			ok(steps < 400, 'the hand ends');
			let moved = false;
			r.seats.forEach((s, i) => {
				if (moved || !s) return;
				const msg = decide(R.viewFor(r, i), { mem: mems[i] });
				if (msg && msg.t === 'game') {
					R.request(r, i, msg); // throws on an illegal move
					moved = true;
				}
			});
			if (!moved) G.timeout(g);
		}
	}
}

test('bots are seats whose id starts with bot:', () => {
	ok(isBot({ id: 'bot:3' }));
	ok(!isBot({ id: 'peer-abc' }));
});

test('aces beat one random hand most of the time', () => {
	const v = {
		you: 0,
		variant: 'holdem',
		hand: { board: [] },
		seats: [{ hole: ['As', 'Ad'].map(parseCard) }, { inHand: true, folded: false, hole: [null, null] }],
	};
	const e = equity(v, 400);
	ok(e > 0.75 && e < 0.95, `equity ${e}`);
});

test("Hold'em: bots only make legal moves", () => play(bots(4, 'poker'), 30));
test('Stud: bots only make legal moves', () => play(bots(5, 'stud'), 20));
test('Street Dice: bots only make legal moves', () => play(bots(3, 'dice'), 30));
test('Five Card Draw: bots only make legal moves, and every chip stays', () => {
	const r = bots(5, 'draw');
	const before = r.seats.reduce((t, s) => t + (s ? s.stack : 0), 0);
	play(r, 30);
	R.tidy(r);
	eq(r.seats.reduce((t, s) => t + (s ? s.stack : 0), 0), before);
	ok(R.table(r, 'draw').g.handNo >= 10, 'hands got played');
});
test('Blackjack: bots only make legal moves, and every chip stays, six at a table', () => {
	const r = bots(6, 'bj');
	const before = r.seats.reduce((t, s) => t + (s ? s.stack : 0), 0);
	play(r, 30);
	R.tidy(r);
	eq(r.seats.reduce((t, s) => t + (s ? s.stack : 0), 0), before);
	ok(R.table(r, 'bj').g.handNo >= 10, 'hands got played');
});
test('Blackjack Duel: a bot hits a small hand and stands on a big one', () => {
	const v = (t) => ({ you: 0, legal: { hit: true, stand: true }, seats: [{ total: t }, { inHand: true, showing: 5, stood: false }] });
	eq(blackjack(v(9), () => 0.5).move, 'hit');
	eq(blackjack(v(19), () => 0.5).move, 'stand');
});
test('Blackjack Duel: a bot raises a strong hand and folds a weak one to a raise at the end', () => {
	const v = (t, legal, phase) => ({ you: 0, legal, hand: { phase }, seats: [{ total: t }, { inHand: true, showing: 10, stood: true }] });
	eq(blackjack(v(20, { check: true, raise: 50 }, 'bet'), () => 0.5).move, 'raise');
	eq(blackjack(v(14, { call: 50, fold: true }, 'last bet'), () => 0.5).move, 'fold');
	eq(blackjack(v(20, { call: 50, fold: true }, 'last bet'), () => 0.5).move, 'call');
});

test('with no person in the room, a broke bot goes straight to crime', () => {
	const r = bots(2);
	r.seats[0].stack = 0;
	r.seats[1].stack = 0; // nothing to pick
	const m = decide(R.viewFor(r, 0, 0), { mem: {}, now: 0, rnd: () => 0 });
	eq(m, { t: 'crime', kind: 'shoplift' });
	R.request(r, 0, m, 0);
	ok(r.seats[0].jobs === 1);
});

test("bots don't lend to bots, or borrow from them", () => {
	const r = bots(2);
	R.addPlayer(r, 'p', 'Human');
	r.seats[0].stack = 0;
	r.seats[1].stack = 5000;
	R.request(r, 0, { t: 'ask', amount: 300 });
	ok(decide(R.viewFor(r, 1), { mem: {}, rnd: () => 0 }) === null, 'no offer to a bot');
	R.request(r, 1, { t: 'offer', to: 0, amount: 300, rate: 0.2 }); // as if a bot did anyway
	eq(decide(R.viewFor(r, 0, 1000), { mem: { askedAt: 0 }, now: 1000 }), null, "a bot's offer is ignored");
	r.seats[2].stack = 0;
	R.request(r, 2, { t: 'ask', amount: 300 }, 0);
	eq(decide(R.viewFor(r, 1), { mem: {}, rnd: () => 0 }).t, 'offer', 'a person is lent to');
});

test('a bot on the floor walks to the busiest table', () => {
	const r = bots(1);
	R.addPlayer(r, 'p', 'Human');
	R.sit(r, 1, 'dice');
	const mem = {};
	eq(decide(R.viewFor(r, 0, 0), { mem, now: 0 }), null, 'walking over');
	eq(decide(R.viewFor(r, 0, 3000), { mem, now: 3000 }), { t: 'sit', table: 'dice' });
});

test('a broke bot leaves the table, a lonely one moves on, a placed one stays', () => {
	const r = bots(2, 'poker');
	r.seats[0].stack = 0;
	eq(decide(R.viewFor(r, 0, 0), { mem: {}, now: 0 }), { t: 'leave' });
	R.leave(r, 1);
	R.sit(r, 1, 'stud');
	const mem = {};
	decide(R.viewFor(r, 1, 0), { mem, now: 0 });
	eq(decide(R.viewFor(r, 1, 20000), { mem, now: 20000 }), { t: 'leave' });
	eq(decide(R.viewFor(r, 1, 20000), { mem: { placed: true }, now: 20000 }), null);
});

test('a bot answers a coin flip', () => {
	const r = bots(2);
	R.challenge(r, 1, 0, 100);
	eq(decide(R.viewFor(r, 0), { mem: {}, rnd: () => 0 }).t, 'answer');
	eq(decide(R.viewFor(r, 0), { mem: {}, rnd: () => 0 }).yes, true);
});

test('a broke bot asks the person, then turns to crime after a minute or a No', () => {
	const r = bots(2);
	R.addPlayer(r, 'p', 'Human');
	r.seats[0].stack = 0;
	const mem = {};
	eq(decide(R.viewFor(r, 0, 0), { mem, now: 0 }).t, 'ask');
	R.request(r, 0, { t: 'ask', amount: 300 }, 0);
	eq(decide(R.viewFor(r, 0, 59000), { mem, now: 59000 }), null, 'still waiting');
	eq(decide(R.viewFor(r, 0, 61000), { mem, now: 61000 }).t, 'crime', 'a minute is up');
	const mem2 = { askedAt: 0 };
	R.request(r, 2, { t: 'decline', to: 0 }, 0);
	eq(decide(R.viewFor(r, 0, 1000), { mem: mem2, now: 1000 }).t, 'crime', 'the person said No');
});

test("a broke bot takes a person's offer, even a dear one", () => {
	const r = bots(1);
	R.addPlayer(r, 'p', 'Human');
	r.seats[0].stack = 0;
	R.request(r, 0, { t: 'ask', amount: 300 });
	R.request(r, 1, { t: 'offer', to: 0, amount: 300, rate: 2 });
	eq(decide(R.viewFor(r, 0), { mem: { askedAt: 0 } }).t, 'accept');
});

test('crimes with a victim only hit bots: never a person, and never the gun', () => {
	const r = bots(3);
	R.addPlayer(r, 'p', 'Human');
	r.seats[3].stack = 5000;
	r.seats[0].stack = 0;
	r.seats[0].debts = [{ to: 'law', amount: 5000 }];
	r.seats[0].xp = 200; // a Don: every crime is open
	r.seats[0].gun = true;
	const seen = new Set();
	for (let k = 0; k < 200; k++) {
		const m = decide(R.viewFor(r, 0, 1e6), { mem: {}, now: 1e6, rnd: Math.random });
		ok(m && m.t === 'crime', JSON.stringify(m));
		if (m.target != null) ok(m.target === 1 || m.target === 2, 'a bot is the mark: ' + JSON.stringify(m));
		seen.add(m.kind);
	}
	for (const k of ['shoplift', 'barburg', 'bankburg', 'pick', 'rob']) ok(seen.has(k), k);
	ok(!seen.has('robpot'), 'no hand going');
	const m = decide(R.viewFor(r, 0, 1e6), { mem: {}, now: 1e6, rnd: () => 0 });
	R.request(r, 0, m, 1e6);
	ok(r.seats[0].jobs === 1, 'the crime goes through');
});

test('bots follow a person: they leave a table without people for one with room', () => {
	const r = bots(3, 'dice');
	R.addPlayer(r, 'p', 'Human');
	R.sit(r, 3, 'stud');
	eq(decide(R.viewFor(r, 0, 0), { mem: {}, now: 0 }), { t: 'leave' });
	eq(decide(R.viewFor(r, 0, 0), { mem: { placed: true }, now: 0 }), null, 'a placed bot stays');
});

test("bots fill a person's table up to 4 players, no more", () => {
	const r = bots(4);
	R.addPlayer(r, 'p', 'Human');
	R.sit(r, 4, 'stud');
	R.sit(r, 1, 'stud');
	R.sit(r, 2, 'stud');
	const go = (i) => {
		const mem = {};
		decide(R.viewFor(r, i, 0), { mem, now: 0 });
		return decide(R.viewFor(r, i, 3000), { mem, now: 3000, rnd: () => 0.5 });
	};
	eq(go(0), { t: 'sit', table: 'stud' }, 'the fourth player');
	R.sit(r, 0, 'stud');
	ok(go(3).table !== 'stud', 'the table is full enough');
});

test('at dice a bot never bets or passes before a person has', () => {
	const r = bots(2, 'dice');
	R.addPlayer(r, 'p', 'Human');
	R.sit(r, 2, 'dice');
	const t = r.tables.find((x) => x.id === 'dice');
	t.g.shooter = 0;
	R.deal(r, 'dice');
	R.request(r, 0, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	eq(decide(R.viewFor(r, 1), { mem: { placed: true }, rnd: () => 0 }), null, 'the person decides first');
	eq(decide(R.viewFor(r, 0), { mem: { placed: true }, now: 99999 }), null, "the shooter won't roll early");
	R.request(r, 2, { t: 'game', table: 'dice', move: 'pass' });
	eq(decide(R.viewFor(r, 1), { mem: { placed: true }, rnd: () => 0 }).move, 'fade');
});

test('a dice shooter waits a while for the others, then rolls', () => {
	const r = bots(3, 'dice');
	const t = r.tables.find((x) => x.id === 'dice');
	R.deal(r, 'dice');
	const sh = t.g.r.shooter;
	const [a] = [0, 1, 2].filter((i) => i !== sh);
	R.request(r, sh, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	R.request(r, a, { t: 'game', table: 'dice', move: 'fade', amount: 30 });
	const mem = { placed: true };
	eq(decide(R.viewFor(r, sh), { mem, now: 1000 }), null, 'gives the others time');
	eq(decide(R.viewFor(r, sh), { mem, now: 13500 }), { t: 'game', table: 'dice', move: 'close' });
});

report();
