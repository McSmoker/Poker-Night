// Room tests: the floor, tables, seats that walk between them, dealers, the rail, duels and
// last call. Run: gjs -m test/room.test.js
import * as R from '../js/room.js';
import * as P from '../js/poker.js';
import * as B from '../js/bank.js';
import { test, eq, ok, throws, report } from './harness.js';

function room(n, at) {
	const r = R.newRoom();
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

test('the dealer chip: whoever sat first, then whoever has been seated longest', () => {
	const r = room(3);
	R.sit(r, 2, 'poker');
	R.sit(r, 0, 'poker');
	R.sit(r, 1, 'poker');
	eq(R.dealer(T(r, 'poker')), 2);
	throws(() => R.request(r, 0, { t: 'deal' }), 'only the dealer deals');
	R.leave(r, 2);
	eq(R.dealer(T(r, 'poker')), 0);
	R.request(r, 0, { t: 'deal' });
	ok(P.handLive(T(r, 'poker').g));
});

test('the poker button moves every hand while the dealer chip stays', () => {
	const r = room(3, 'poker');
	const g = T(r, 'poker').g;
	R.deal(r, 'poker');
	const b1 = g.button;
	foldOut(r, 'poker');
	R.deal(r, 'poker');
	ok(g.button !== b1, 'button moved');
	eq(R.dealer(T(r, 'poker')), 0, 'dealer chip stayed');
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
	eq(R.net(r, 2), 0, 'chips in play still count');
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

test('a player who disconnects on their turn is folded; an away dealer passes the chip', () => {
	const r = room(3, 'poker');
	R.deal(r, 'poker');
	const g = T(r, 'poker').g;
	const i = g.hand.toAct;
	R.disconnect(r, i);
	ok(g.seats[i].folded);
	R.disconnect(r, 0);
	ok(R.dealer(T(r, 'poker')) !== 0);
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
	throws(() => R.request(r, 0, { t: 'bank', amount: 100 }));
	R.leave(r, 0);
	R.request(r, 0, { t: 'bank', amount: 100 });
	eq(r.seats[0].stack, 100);
});

test('jail keeps you off the tables but you can watch', () => {
	const r = room(2);
	r.seats[0].jailUntil = Date.now() + 60000;
	throws(() => R.sit(r, 0, 'poker'));
	R.watch(r, 0, 'poker');
	ok(R.viewFor(r, 1).players[0].jailMs > 0);
});

// ---------- heads-up ----------

test('a heads-up challenge opens a two-seat table that closes when one leaves', () => {
	const r = room(3);
	R.sit(r, 1, 'poker');
	const id = R.challenge(r, 0, 1, 'stud');
	eq(R.viewFor(r, 1).challenges.length, 1);
	throws(() => R.answer(r, 2, id, true), 'not yours');
	const tid = R.answer(r, 1, id, true);
	const t = T(r, tid);
	eq(t.max, 2);
	eq(R.seated(t), [0, 1]);
	eq(R.dealer(t), 0, 'the challenger sat first');
	eq(R.tableOf(r, 1).id, tid, 'moved from Hold\'em');
	throws(() => R.sit(r, 2, tid), 'private');
	R.deal(r, tid);
	R.leave(r, 0);
	ok(T(r, tid), 'stays for the hand');
	while (P.handLive(t.g)) R.request(r, t.g.hand.toAct, { t: 'game', table: tid, move: 'fold' });
	R.tidy(r);
	eq(T(r, tid), null, 'table gone');
	eq(R.tableOf(r, 1), null, 'both back on the floor');
	eq(r.seats[0].stack + r.seats[1].stack, 2000);
});

test('a challenge can be declined or withdrawn', () => {
	const r = room(2);
	const id = R.challenge(r, 0, 1, 'dice');
	R.request(r, 1, { t: 'answer', id, yes: false });
	eq(r.challenges, []);
	const id2 = R.challenge(r, 0, 1, 'dice');
	R.request(r, 0, { t: 'answer', id: id2, yes: false });
	eq(r.challenges, []);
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
	R.request(r, 2, { t: 'game', table: 'dice', move: 'stake', amount: 20 }, 0);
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

test('a bank loan counts against you in the standings', () => {
	const r = room(2);
	r.seats[0].stack = 0;
	r.seats[1].stack = 2000;
	B.bankLoan(r, 0, 1000);
	eq(R.net(r, 0), -1500, 'down the 1,000 you started with and the 500 interest');
});

await report();
