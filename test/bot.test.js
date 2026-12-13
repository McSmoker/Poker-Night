// Bot tests: it only plays legal moves and uses the broke menu. Run: gjs -m test/bot.test.js
import * as R from '../js/room.js';
import { decide, equity, isBot } from '../js/bot.js';
import { parseCard } from '../js/poker.js';
import { test, eq, ok, report } from './harness.js';

function bots(n, game) {
	const r = R.newRoom();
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

test('a broke bot asks the table, then borrows or tries crime', () => {
	const r = bots(2);
	r.seats[0].stack = 0;
	r.seats[1].stack = 2000;
	const mem = {};
	eq(decide(R.viewFor(r, 0, 0), { mem, now: 0 }).t, 'ask');
	R.request(r, 0, { t: 'ask', amount: 300 }, 0);
	eq(decide(R.viewFor(r, 0, 1000), { mem, now: 1000 }), null, 'waits for offers');
	const later = decide(R.viewFor(r, 0, 30000), { mem, now: 30000 });
	ok(['bank', 'gamble', 'crime'].includes(later.t), later.t);
});

test('a bot takes a friend offer that beats the bank', () => {
	const r = bots(2);
	r.seats[0].stack = 0;
	r.seats[1].stack = 2000;
	R.request(r, 0, { t: 'ask', amount: 300 });
	R.request(r, 1, { t: 'offer', to: 0, amount: 300, rate: 0.2 });
	eq(decide(R.viewFor(r, 0), { mem: {} }).t, 'accept');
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

test('a bot holding the dealer chip deals the first hand', () => {
	const r = bots(2, 'poker');
	const mem = {};
	eq(decide(R.viewFor(r, 0, 0), { mem, now: 0 }), null);
	eq(decide(R.viewFor(r, 0, 3000), { mem, now: 3000 }), { t: 'deal' });
	eq(decide(R.viewFor(r, 1, 3000), { mem: {}, now: 3000 }), null, 'not the dealer');
});

test('a bot answers a challenge', () => {
	const r = bots(2);
	R.challenge(r, 1, 0, 'poker');
	eq(decide(R.viewFor(r, 0), { mem: {} }).t, 'answer');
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
