// Room tests: the floor, tables, seats that walk between them, dealers, the rail, duels and
// last call. Run: gjs -m test/room.test.js
import * as R from '../js/room.js';
import * as P from '../js/poker.js';
import * as B from '../js/bank.js';
import { test, eq, ok, throws, report } from './harness.js';
const ALL = ['poker', 'stud', 'dice']; // Hold'em is off the floor, but its table is handy for tests

function room(n, at) {
	const r = R.newRoom({ tables: ALL });
	for (let i = 0; i < n; i++) {
		R.addPlayer(r, 'id' + i, 'P' + i);
		if (at) R.sit(r, i, at);
	}
	return r;
}
const T = (r, id) => R.table(r, id);
const foldOut = (r, id) => {
	const g = T(r, id).g;
	while (P.handLive(g)) R.request(r, g.hand.toAct, { t: 'game', table: id, move: 'fold' }, 0);
};

test('the floor has one table per game, and players start on the floor', () => {
	const r = room(2);
	eq(r.tables.map((t) => t.id), ['poker', 'stud', 'dice']);
	eq(R.newRoom().tables.map((t) => t.id), ['stud', 'draw', 'bj', 'dice'], "Hold'em is off the floor");
	eq(R.tableOf(r, 0), null);
	eq(r.seats.filter(Boolean).map((s) => s.stack), [1000, 1000]);
	const v = R.viewFor(r, 0);
	eq(v.at, null);
	eq(v.tables[0].seated, []);
});

test('a table shares the player objects, so chips walk with you', () => {
	const r = room(2, 'poker');
	ok(T(r, 'poker').g.seats[0] === r.seats[0]);
	R.deal(r, 'poker');
	foldOut(r, 'poker');
	R.tidy(r);
	const after = r.seats[0].stack;
	ok(after !== 1000, 'someone won the blinds');
	R.leave(r, 0);
	R.sit(r, 0, 'dice');
	eq(T(r, 'dice').g.seats[0].stack, after);
	eq(r.seats[0].stack + r.seats[1].stack, 2000);
});

test('one table at a time; full tables and broke players are refused', () => {
	const r = room(9);
	R.sit(r, 0, 'poker');
	throws(() => R.sit(r, 0, 'dice'), 'leave first');
	for (let i = 1; i < 8; i++) R.sit(r, i, 'poker');
	throws(() => R.sit(r, 8, 'poker'), 'eight seats');
	r.seats[8].stack = 0;
	throws(() => R.sit(r, 8, 'dice'), 'no chips');
});

test('the dealer deals by themselves: quickly at first, then a pause between hands', () => {
	const r = room(3);
	const t = T(r, 'poker');
	eq(R.dealIn(r, t), -1, 'nobody sits');
	R.sit(r, 0, 'poker');
	eq(R.dealIn(r, t), -1, 'one player');
	R.sit(r, 1, 'poker');
	eq(R.dealIn(r, t), R.FIRST_DEAL_MS);
	eq(R.request(r, 0, { t: 'deal' }), false, 'nobody presses Deal any more');
	R.deal(r, 'poker');
	eq(R.dealIn(r, t), -1, 'a hand is going');
	foldOut(r, 'poker');
	R.tidy(r);
	eq(R.dealIn(r, t), R.DEAL_PAUSE_MS);
});

test('the poker button moves every hand', () => {
	const r = room(3, 'poker');
	const g = T(r, 'poker').g;
	R.deal(r, 'poker');
	const b1 = g.button;
	foldOut(r, 'poker');
	R.deal(r, 'poker');
	ok(g.button !== b1, 'button moved');
});

test("the whole casino's stakes go up a step every half hour on the clock", () => {
	const r = room(2, 'poker');
	const t = T(r, 'poker');
	const hand = (now) => {
		R.deal(r, 'poker', now);
		foldOut(r, 'poker');
		R.tidy(r, now);
	};
	hand(0);
	eq(r.clockAt, 0, 'the first hand with a person starts the clock');
	hand(R.STEP_MS - 1);
	eq(t.level, 0);
	eq(R.viewFor(r, 0, R.STEP_MS - 60000).table.nextStepMs, 60000, 'a minute to go');
	R.deal(r, 'poker', R.STEP_MS);
	eq(t.level, 1);
	eq(t.g.mult, R.STAKES[1]);
	eq(R.viewFor(r, 0, R.STEP_MS).table.stakes, 'blinds 20/40');
	foldOut(r, 'poker');
	R.tidy(r, R.STEP_MS);
	eq(T(r, 'stud').level, 1, 'every table goes up');
	eq(T(r, 'stud').g.mult, R.STAKES[1]);
	R.tick(r, 10 * R.STEP_MS);
	eq([r.level, r.mult], [R.CLOCK_TOP, 10], 'the clock stops at ×10');
	eq(R.viewFor(r, 0, 10 * R.STEP_MS).table.nextStepMs, 0);
	R.leave(r, 0);
	R.leave(r, 1);
	eq(t.level, R.CLOCK_TOP, 'an empty table keeps the casino stakes');
	R.endNight(r, 10 * R.STEP_MS);
	eq(r.mult, 20, 'last call: high rollers');
	R.resumeNight(r);
	eq(r.mult, 10, 'back to the clock');
});

test('hands with only bots in them do not start the stakes clock', () => {
	const r = R.newRoom({ tables: ALL });
	R.addPlayer(r, 'bot:1', 'Bot Fox');
	R.addPlayer(r, 'bot:2', 'Bot Panda');
	R.addPlayer(r, 'id3', 'Anne');
	R.sit(r, 0, 'poker');
	R.sit(r, 1, 'poker');
	for (let k = 0; k < 3; k++) {
		R.deal(r, 'poker', k * R.STEP_MS);
		foldOut(r, 'poker');
		R.tidy(r, k * R.STEP_MS);
	}
	eq([r.clockAt, r.level], [null, 0], 'bots only');
	R.sit(r, 2, 'poker');
	R.deal(r, 'poker', 5 * R.STEP_MS);
	foldOut(r, 'poker');
	R.tidy(r, 5 * R.STEP_MS);
	eq([r.clockAt, r.level], [5 * R.STEP_MS, 0], 'a person was dealt in');
	eq(R.viewFor(r, 2, 5 * R.STEP_MS).table.nextStepMs, R.STEP_MS);
});

test('the community chest pays the most to last place, and nothing to the dead', () => {
	const r = room(4);
	[100, 900, 400, 2000].forEach((n, i) => (r.seats[i].stack = n));
	r.seats[1].dead = true;
	r.bank.chest = 600;
	const paid = R.payChest(r, 0);
	eq(paid, [[0, 300], [2, 200], [3, 100]], 'last 3 parts, then 2, then 1');
	eq([r.seats[0].stack, r.seats[1].stack, r.bank.chest], [400, 900, 0]);
	r.clockAt = 0;
	r.bank.chest = 60;
	R.tick(r, R.STEP_MS);
	eq(r.bank.chest, 0, 'it pays out on the stakes clock too');
});

test("stakes come back down when fewer than two players can pay them", () => {
	const r = room(3, 'dice');
	const t = T(r, 'dice');
	r.level = 3;
	r.mult = t.g.mult = R.STAKES[3]; // minimum 100
	t.level = 3;
	r.seats[1].stack = 50;
	r.seats[2].stack = 50;
	R.tidy(r);
	eq(t.level, 1, 'two players can pay 40');
	eq(R.viewFor(r, 0).table.stakes, 'min 40');
});

test('leaving mid-hand stands you up when the hand is over', () => {
	const r = room(3, 'poker');
	R.deal(r, 'poker');
	eq(R.leave(r, 1), 'after');
	ok(R.viewFor(r, 1).table.leaving);
	ok(R.tableOf(r, 1), 'still seated');
	foldOut(r, 'poker');
	R.tidy(r);
	eq(R.tableOf(r, 1), null, 'stood up');
	eq(R.leave(r, 0), 'now');
});

test('changing your mind: stay seated', () => {
	const r = room(2, 'poker');
	R.deal(r, 'poker');
	R.request(r, 0, { t: 'leave' });
	R.request(r, 0, { t: 'stay' });
	foldOut(r, 'poker');
	R.tidy(r);
	ok(R.tableOf(r, 0));
});

test('tables run on their own, each with its own hands', () => {
	const r = room(4);
	R.sit(r, 0, 'poker');
	R.sit(r, 1, 'poker');
	R.sit(r, 2, 'dice');
	R.sit(r, 3, 'dice');
	R.deal(r, 'poker');
	R.deal(r, 'dice');
	ok(P.handLive(T(r, 'poker').g));
	R.request(r, 2, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	throws(() => R.request(r, 2, { t: 'game', table: 'poker', move: 'fold' }), 'not your table');
	eq(R.score(r, 2), 1000, 'chips in play still count');
	const v = R.viewFor(r, 0);
	eq(v.tables.find((t) => t.id === 'dice').pot, 100);
	ok(v.tables.find((t) => t.id === 'poker').pot === 30);
});

test('settling waits for each seat\'s own table', () => {
	const r = room(4);
	R.sit(r, 0, 'poker');
	R.sit(r, 1, 'poker');
	R.sit(r, 2, 'dice');
	R.sit(r, 3, 'dice');
	R.deal(r, 'poker');
	R.deal(r, 'dice');
	ok(r.seats[2].mark != null);
	foldOut(r, 'poker');
	R.tidy(r);
	ok(r.seats[0].mark == null, 'poker settled');
	ok(r.seats[2].mark != null, 'dice still going');
});

test('rejoining by name keeps the seat, the chips and the table', () => {
	const r = room(2, 'poker');
	r.seats[1].stack = 777;
	R.disconnect(r, 1);
	ok(!r.seats[1].connected);
	eq(R.addPlayer(r, 'new-id', 'p1'), 1);
	eq(r.seats[1].stack, 777);
	eq(R.tableOf(r, 1).id, 'poker');
});

test('a player who disconnects on their turn is folded', () => {
	const r = room(3, 'poker');
	R.deal(r, 'poker');
	const g = T(r, 'poker').g;
	const i = g.hand.toAct;
	R.disconnect(r, i);
	ok(g.seats[i].folded);
});

test('removing an away seat frees it, between hands', () => {
	const r = room(2, 'poker');
	R.disconnect(r, 1);
	ok(R.removeSeat(r, 1));
	eq(R.tableOf(r, 1), null);
	eq(R.addPlayer(r, 'x', 'Newbie'), 1);
	eq(r.seats[1].stack, 1000);
});

test('watching from the rail shows the table without anyone\'s face-down cards', () => {
	const r = room(3);
	R.sit(r, 0, 'poker');
	R.sit(r, 1, 'poker');
	R.request(r, 2, { t: 'watch', table: 'poker' });
	R.deal(r, 'poker');
	const v = R.viewFor(r, 2);
	eq(v.watching, 'poker');
	eq(v.at, null);
	ok(v.seats[0].hole.every((c) => c === null), 'hidden');
	eq(v.legal, null);
	eq(R.viewFor(r, 0).table.watchers, [2], 'players see who watches');
	throws(() => R.request(r, 2, { t: 'game', table: 'poker', move: 'fold' }));
	R.request(r, 2, { t: 'unwatch' });
	eq(R.viewFor(r, 2).watching, null);
});

test('the broke menu is at the Bank window, not at a table', () => {
	const r = room(2, 'poker');
	r.seats[0].stack = 0;
	throws(() => R.request(r, 0, { t: 'ask', amount: 100 }));
	R.leave(r, 0);
	R.request(r, 0, { t: 'ask', amount: 100 });
	eq(r.bank.requests[0].amount, 100);
	eq(R.request(r, 0, { t: 'bank', amount: 100 }), false, 'the bank does not lend');
	eq(r.seats[0].stack, 0);
});

test('jail keeps you off the tables but you can watch', () => {
	const r = room(2);
	r.seats[0].jailUntil = Date.now() + 60000;
	throws(() => R.sit(r, 0, 'poker'));
	R.watch(r, 0, 'poker');
	ok(R.viewFor(r, 1).players[0].jailMs > 0);
});

// ---------- heads-up ----------

test('a challenge is a coin flip: the winner takes both stakes, and nobody moves', () => {
	const r = room(3);
	R.sit(r, 1, 'poker');
	throws(() => R.challenge(r, 0, 1, 5000), 'more than you have');
	const id = R.challenge(r, 0, 1, 100);
	eq(R.viewFor(r, 1).challenges[0].stake, 100);
	throws(() => R.answer(r, 2, id, true), 'not yours');
	const f = R.answer(r, 1, id, true);
	const loser = f.winner === 0 ? 1 : 0;
	eq(r.seats[f.winner].stack, 1100);
	eq(r.seats[loser].stack, 900);
	eq(R.tableOf(r, 1).id, 'poker', 'still at their table');
	eq(R.tableOf(r, 0), null);
	eq(R.viewFor(r, 0).flips.length, 1);
	eq(R.viewFor(r, 2).flips.length, 0, 'only the two see it');
});

test('a coin flip counts like a hand: a loss uses up loaned chips', () => {
	const r = room(2);
	r.seats[0].stack = 0;
	B.bankLoan(r, 0, 200);
	const id = R.challenge(r, 1, 0, 200);
	r.rand = () => 1; // the challenger wins
	R.request(r, 0, { t: 'answer', id, yes: true });
	eq(r.seats[0].stack, 0);
	eq(r.seats[0].loan, null, 'the loan came due');
	eq(B.owes(r, 0), 300);
});

test('a challenge can be declined or withdrawn', () => {
	const r = room(2);
	const id = R.challenge(r, 0, 1, 50);
	R.request(r, 1, { t: 'answer', id, yes: false });
	eq(r.challenges, []);
	const id2 = R.challenge(r, 0, 1, 50);
	R.request(r, 0, { t: 'answer', id: id2, yes: false });
	eq(r.challenges, []);
	eq(r.seats[0].stack + r.seats[1].stack, 2000);
});

// ---------- the bar ----------

test('the bar sells up to three cards, for cash, on the floor; the money leaves', () => {
	const r = room(2);
	R.request(r, 0, { t: 'buy', card: 'peek' });
	R.request(r, 0, { t: 'buy', card: 'peek' });
	R.request(r, 0, { t: 'buy', card: 'mull' });
	eq(r.seats[0].stack, 800);
	eq(R.viewFor(r, 0).cards, { peek: 2, mull: 1, sleeve: 0, loaded: 0 });
	throws(() => R.request(r, 0, { t: 'buy', card: 'sleeve' }), 'three in all');
	R.sit(r, 1, 'stud');
	throws(() => R.request(r, 1, { t: 'buy', card: 'peek' }), 'at a table');
	r.seats[1].stack = 0;
	R.leave(r, 1);
	B.bankLoan(r, 1, 200);
	throws(() => R.request(r, 1, { t: 'buy', card: 'peek' }), 'not with borrowed chips');
});

test('bar prices go up with the highest stakes on the floor', () => {
	const r = room(2);
	eq(R.viewFor(r, 0).bar.sleeve.price, 200);
	T(r, 'dice').g.mult = 5;
	eq(R.viewFor(r, 0).bar.sleeve.price, 1000);
	eq(R.viewFor(r, 0).bountyMin, 500);
	R.request(r, 0, { t: 'buy', card: 'peek' });
	eq(r.seats[0].stack, 750);
});

test('Ace up the Sleeve: an ace from the deck, unless the dealer notices', () => {
	const r = room(3, 'stud');
	R.deal(r, 'stud');
	const g = T(r, 'stud').g;
	const i = g.hand.toAct;
	r.seats[i].cards = { sleeve: 2 };
	const k = R.viewFor(r, i).hustle.sleeve[0];
	r.rand = (n) => (n === 1000 ? 999 : 0); // not caught; the first ace left in the deck
	R.request(r, i, { t: 'sleeve', table: 'stud', card: k });
	eq(P.rankOf(r.seats[i].hole[k]), 12);
	eq(new Set([...[0, 1, 2].flatMap((j) => r.seats[j].hole), ...g.hand.deck.slice(g.hand.ptr)]).size, 52, 'swapped, not copied');
	ok(!(R.viewFor(r, i).hustle || {}).sleeve, 'once a hand');
	eq(r.seats[i].cards.sleeve, 1);
});

test('caught with an ace up the sleeve: folded, jailed, stood up, and everyone hears it', () => {
	const r = room(3, 'stud');
	R.deal(r, 'stud');
	const g = T(r, 'stud').g;
	const i = g.hand.toAct;
	r.seats[i].cards = { sleeve: 1 };
	const k = R.viewFor(r, i).hustle.sleeve[0];
	r.rand = () => 0;
	R.request(r, i, { t: 'sleeve', table: 'stud', card: k }, 0);
	ok(r.seats[i].folded);
	ok(B.jailed(r.seats[i], 1));
	ok(T(r, 'stud').leaving.includes(i));
	for (const j of [0, 1, 2]) ok(R.viewFor(r, j).news.some((n) => n.kind === 'cheat' && n.seat === i));
	foldOut(r, 'stud');
	R.tidy(r, 0);
	eq(R.tableOf(r, i), null, 'off to jail');
});

test('Loaded Dice: a sure natural, or caught and paying the faders double', () => {
	const r = room(3, 'dice');
	const g = T(r, 'dice').g;
	g.shooter = 0;
	r.seats[0].cards = { loaded: 2 };
	const round = () => {
		R.deal(r, 'dice');
		R.request(r, 0, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
		R.request(r, 1, { t: 'game', table: 'dice', move: 'fade', amount: 60 });
		R.request(r, 2, { t: 'game', table: 'dice', move: 'fade', amount: 40 });
		eq(R.viewFor(r, 0).legal, { roll: true, loaded: true });
	};
	round();
	r.rand = () => 999;
	R.request(r, 0, { t: 'game', table: 'dice', move: 'loaded' }, 0);
	ok([7, 11].includes(g.r.result.total));
	eq([r.seats[0].stack, r.seats[1].stack, r.seats[2].stack], [1100, 940, 960]);
	round();
	r.rand = () => 0;
	R.request(r, 0, { t: 'game', table: 'dice', move: 'loaded' }, 0);
	eq([r.seats[0].stack, r.seats[1].stack, r.seats[2].stack], [900, 1060, 1040], 'the line lost, and as much again');
	ok(B.jailed(r.seats[0], 1));
	eq(R.tableOf(r, 0), null);
	ok(g.shooter !== 0, 'the dice move on');
});

test('a bounty goes to whoever takes the last chip, or back at the end of the night', () => {
	const r = room(3);
	throws(() => R.request(r, 0, { t: 'bounty', on: 0, amount: 100 }), 'not yourself');
	throws(() => R.request(r, 0, { t: 'bounty', on: 1, amount: 50 }), 'at least 100');
	R.request(r, 0, { t: 'bounty', on: 1, amount: 200 });
	R.request(r, 2, { t: 'bounty', on: 1, amount: 100 });
	eq(R.viewFor(r, 2).players[1].bounty, 300);
	eq(r.seats[0].stack, 800);
	// P2 takes all of P1's chips in a coin flip.
	r.seats[1].stack = 300;
	r.rand = () => 1;
	const id = R.challenge(r, 1, 2, 300);
	r.rand = () => 0; // the coin falls for P2
	R.request(r, 2, { t: 'answer', id, yes: true });
	eq(r.seats[2].stack, 900 + 300 + 300);
	eq(R.viewFor(r, 0).players[1].bounty, 0);
	ok(R.viewFor(r, 0).news.some((n) => n.kind === 'bounty' && n.seat === 2 && n.amount === 300));
	R.request(r, 0, { t: 'bounty', on: 2, amount: 100 });
	R.endNight(r);
	eq(r.seats[0].stack, 800, 'nobody collected: it comes back');
});

test('Peek at Stud: you see one of their face-down cards; they know someone looked', () => {
	const r = room(3, 'stud');
	r.seats[0].cards = { peek: 1 };
	R.deal(r, 'stud');
	const v0 = R.viewFor(r, 0);
	ok(v0.hustle.peek.includes(1));
	R.request(r, 0, { t: 'peek', table: 'stud', seat: 1 });
	const seen = R.viewFor(r, 0).seats[1].hole.filter((c) => c != null).length;
	eq(seen, 2, 'the up card and one peeked card');
	eq(R.viewFor(r, 2).seats[1].hole.filter((c) => c != null).length, 1, 'others still see one');
	ok(R.viewFor(r, 1).seats[1].peeked);
	eq(r.seats[0].cards.peek, 0);
	throws(() => R.request(r, 0, { t: 'peek', table: 'stud', seat: 2 }), 'once');
});

test('Mulligan at Stud: on your turn, swap a face-down card', () => {
	const r = room(3, 'stud');
	R.deal(r, 'stud');
	const g = T(r, 'stud').g;
	const i = g.hand.toAct;
	r.seats[i].cards = { mull: 1 };
	const before = r.seats[i].hole[0];
	R.request(r, i, { t: 'mulligan', table: 'stud', card: 0 });
	ok(r.seats[i].hole[0] !== before);
	eq(r.seats[i].cards.mull, 0);
});

test('Mulligan at Stud works on a later street too, on any face-down card', () => {
	const r = room(2, 'stud');
	R.deal(r, 'stud');
	const g = T(r, 'stud').g;
	while (g.hand.street === 0) {
		const i = g.hand.toAct;
		const L = R.viewFor(r, i).legal;
		R.request(r, i, { t: 'game', table: 'stud', move: L.check ? 'check' : 'call' });
	}
	const i = g.hand.toAct;
	r.seats[i].cards = { mull: 1 };
	eq(R.viewFor(r, i).hustle.mull, [0, 1]);
	const before = r.seats[i].hole[1];
	R.request(r, i, { t: 'mulligan', table: 'stud', card: 1 });
	ok(r.seats[i].hole[1] !== before);
	eq(r.seats[i].cards.mull, 0);
});

test('Mulligan at dice: a come-out craps may be rolled again, once', () => {
	const r = room(2, 'dice');
	const g = T(r, 'dice').g;
	const rolls = []; // rand(6) results: a die shows one more
	g.rand = () => rolls.shift() ?? 0;
	g.shooter = 0;
	r.seats[0].cards = { mull: 1 };
	R.deal(r, 'dice');
	R.request(r, 0, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	R.request(r, 1, { t: 'game', table: 'dice', move: 'fade', amount: 100 });
	rolls.push(0, 0, 3, 3); // 1+1 = 2, craps; then 4+4 = 8
	R.request(r, 0, { t: 'game', table: 'dice', move: 'roll' });
	eq(g.r.phase, 'mull');
	eq(R.viewFor(r, 0).legal, { mulligan: true, keep: true });
	R.request(r, 0, { t: 'game', table: 'dice', move: 'mulligan' });
	eq(g.r.point, 8);
	eq(r.seats[0].cards.mull, 0);
});

// ---------- last call ----------

test('last call: the hand going on is the last one, idle tables get one more', () => {
	const r = room(4);
	R.sit(r, 0, 'poker');
	R.sit(r, 1, 'poker');
	R.sit(r, 2, 'dice');
	R.sit(r, 3, 'dice');
	R.deal(r, 'poker');
	R.request(r, 0, { t: 'end' }, 0);
	ok(!r.ended);
	ok(R.viewFor(r, 2).lastCall);
	foldOut(r, 'poker');
	R.tidy(r, 0);
	throws(() => R.deal(r, 'poker'), 'poker played its last hand');
	ok(!r.ended, 'dice still owes a round');
	R.deal(r, 'dice');
	eq(T(r, 'dice').g.mult, 20, 'the last hand is for high rollers');
	R.request(r, 2, { t: 'game', table: 'dice', move: 'stake', amount: 400 }, 0);
	R.request(r, 3, { t: 'game', table: 'dice', move: 'pass' }, 0);
	R.tidy(r, 0);
	ok(r.ended, 'every table done');
	eq(R.tableOf(r, 0), null, 'everyone back on the floor');
	throws(() => R.sit(r, 0, 'poker'));
	R.resumeNight(r);
	R.sit(r, 0, 'poker');
});

test('last call times out for a table nobody deals at', () => {
	const r = room(2, 'poker');
	R.endNight(r, 0);
	R.tidy(r, 1000);
	ok(!r.ended);
	R.tidy(r, R.LAST_CALL_MS);
	ok(r.ended);
	ok(!R.viewFor(r, 0).table, 'back on the floor');
});

test('hot tables: a big pot glows and an all-in shows', () => {
	const r = room(2, 'poker');
	R.deal(r, 'poker');
	const g = T(r, 'poker').g;
	R.request(r, g.hand.toAct, { t: 'game', table: 'poker', move: 'raise', amount: 1000 });
	const s = R.viewFor(r, 0).tables[0];
	ok(s.allIn);
	ok(s.hot);
});

test('the score is bank plus clean cash: everyone starts at the start stack', () => {
	const r = room(3);
	eq(R.standings(r).map((p) => p.score), [1000, 1000, 1000]);
	r.seats[0].stack = 0;
	r.seats[1].stack = 2000;
	B.bankLoan(r, 0, 1000);
	eq(R.score(r, 0), 0, 'borrowed chips count for nothing, and a debt never goes below 0');
	r.seats[2].stack = 300;
	r.seats[2].dirty = 200;
	r.seats[2].banked = 400;
	eq(R.score(r, 2), 500, 'bank and clean cash; dirty chips count for nothing');
});

test('a caught cheat pays twice the card price, and heat rises with every cheat', () => {
	const r = room(3, 'stud');
	for (const s of r.seats) if (s) s.cards = { sleeve: 1 };
	const g = T(r, 'stud').g;
	// Deal until whoever acts first has a face-down card to swap (the shuffle is random).
	do {
		if (P.handLive(g)) foldOut(r, 'stud');
		R.deal(r, 'stud');
	} while (!(R.viewFor(r, g.hand.toAct).hustle || {}).sleeve);
	const i = g.hand.toAct;
	r.seats[i].banked = 1000;
	const k = R.viewFor(r, i).hustle.sleeve[0];
	r.rand = () => 0;
	R.request(r, i, { t: 'sleeve', table: 'stud', card: k }, 0);
	eq(B.banked(r.seats[i]), 600, 'a 400 fine from the bank');
	eq(R.viewFor(r, i).heat, 1);
	ok(R.viewFor(r, 0).news.some((n) => n.kind === 'cheat' && n.fine === 400));
});

test('the gun: a Don buys it with dirty money, and one shot ends the night', () => {
	const r = room(4);
	R.sit(r, 1, 'stud');
	R.sit(r, 2, 'stud');
	R.deal(r, 'stud');
	const s = r.seats[0];
	s.stack = s.dirty = 2500;
	s.banked = 700;
	throws(() => R.request(r, 0, { t: 'gun' }, 0), 'only a Don');
	s.xp = 90;
	r.mult = 10;
	eq(B.gunPrice(r), 2000, 'the price does not grow with the stakes');
	R.request(r, 0, { t: 'gun' }, 0);
	eq([s.gun, s.stack, s.dirty], [true, 500, 500]);
	r.seats[3].stack = 600;
	r.seats[3].banked = 100;
	throws(() => R.request(r, 3, { t: 'shoot', on: 0 }, 0), 'no gun');
	const before = r.seats[1].stack + r.seats[2].stack + R.inPlay(r, 1) + R.inPlay(r, 2);
	R.request(r, 0, { t: 'shoot', on: 3 }, 0);
	ok(r.ended, 'the night is over');
	ok(!P.handLive(T(r, 'stud').g), 'every hand stopped');
	eq(R.tableOf(r, 1), null);
	eq([r.seats[3].stack, B.banked(r.seats[3]), r.seats[3].dead], [0, 100, true], "the dead's cash on hand is gone");
	eq(B.banked(s), 0, "the shooter's bank is seized");
	eq([r.shot.lost, r.shot.seized], [600, 700]);
	eq(r.bank.chest, 0, 'the chest paid it all out');
	eq(r.seats[1].stack + r.seats[2].stack, before + 1300, 'to the living, not the shooter or the dead');
	ok(B.jailed(r.seats[0], 1e8), 'the shooter is in jail for good');
	eq(B.nextRelease(r, 0), 0, 'nobody waits for that sentence');
	const v = R.viewFor(r, 1);
	eq([v.shot.byName, v.shot.onName], ['P0', 'P3']);
	eq(v.standings.find((p) => p.seat === 0).score, 0, 'the shooter has nothing left that counts');
	eq(v.standings.find((p) => p.seat === 3).score, 100, 'the dead still count their bank');
	throws(() => R.sit(r, 3, 'dice'), 'the dead stay dead');
	R.resumeNight(r);
	eq(R.viewFor(r, 1).shot, null);
	throws(() => R.sit(r, 3, 'dice'));
});

await report();
