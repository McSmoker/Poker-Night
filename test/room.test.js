// Room tests: shared seats and chips, rejoining, rebuys, switching games. Run: gjs -m test/room.test.js
import * as R from '../js/room.js';
import * as P from '../js/poker.js';
import { test, eq, ok, throws, report } from './harness.js';

function room(n) {
	const r = R.newRoom();
	for (let i = 0; i < n; i++) R.addPlayer(r, 'id' + i, 'P' + i);
	return r;
}

test('starts on Hold\'em with everyone at the start stack', () => {
	const r = room(2);
	eq(r.current, 'poker');
	eq(r.seats.filter(Boolean).map((s) => s.stack), [1000, 1000]);
});

test('the room and the game share the same seats', () => {
	const r = room(2);
	ok(r.games.poker.seats === r.seats);
	P.startHand(r.games.poker);
	R.action(r, r.games.poker.hand.toAct, { game: 'poker', move: 'fold' });
	eq(r.seats[0].stack + r.seats[1].stack, 2000, 'chips stay in the room');
});

test("can't switch in the middle of a hand; unknown games are refused", () => {
	const r = room(2);
	P.startHand(r.games.poker);
	throws(() => R.switchGame(r, 'nope'));
	R.switchGame(r, 'poker'); // staying on the same game is fine
});

test('actions for a game that is not on are refused', () => {
	const r = room(2);
	throws(() => R.action(r, 0, { game: 'other', move: 'fold' }));
});

test('rejoining by name keeps the seat and chips', () => {
	const r = room(2);
	r.seats[1].stack = 777;
	R.disconnect(r, 1);
	ok(!r.seats[1].connected);
	eq(R.addPlayer(r, 'new-id', 'p1'), 1);
	eq(r.seats[1].stack, 777);
	ok(r.seats[1].connected);
});

test('a player who leaves on their turn is folded', () => {
	const r = room(3);
	P.startHand(r.games.poker);
	const i = r.games.poker.hand.toAct;
	R.disconnect(r, i);
	ok(r.seats[i].folded);
	ok(r.games.poker.hand.toAct !== i);
});

test('a new player during a hand gets clean hand fields', () => {
	const r = room(2);
	P.startHand(r.games.poker);
	const i = R.addPlayer(r, 'id9', 'Late');
	const v = R.viewFor(r, i);
	eq(v.seats[i].hole, []);
	ok(!v.seats[i].inHand);
});

test('rebuy only when nearly broke and not in a hand', () => {
	const r = room(2);
	throws(() => R.rebuy(r, 0));
	r.seats[0].stack = 5;
	R.rebuy(r, 0);
	eq(r.seats[0].stack, 1005);
	ok(!R.viewFor(r, 0).canRebuy);
});

test('removing a seat frees it for the next player', () => {
	const r = room(2);
	R.disconnect(r, 1);
	ok(R.removeSeat(r, 1));
	eq(R.addPlayer(r, 'x', 'Newbie'), 1);
	eq(r.seats[1].stack, 1000);
});

// ---------- Underdog's Call ----------

test('the three games are in the room, sharing the seats', () => {
	const r = room(2);
	eq(R.GAMES.map((G) => G.name), ['poker', 'dice', 'stud']);
	ok(r.games.dice.seats === r.seats && r.games.stud.seats === r.seats);
});

test('nobody is the underdog while everyone is even; then the one furthest behind', () => {
	const r = room(3);
	eq(R.underdog(r), -1);
	eq(R.picker(r), 0, 'the host picks');
	r.seats[2].stack = 400;
	r.seats[1].stack = 1600;
	eq(R.underdog(r), 2);
	eq(R.net(r, 2), -600);
	r.seats[0].stack = 400;
	eq(R.underdog(r), -1, 'a tie for last: no underdog');
});

test('rebuys count against you', () => {
	const r = room(2);
	r.seats[0].stack = 0;
	R.rebuy(r, 0);
	r.seats[1].stack = 1000;
	eq(R.net(r, 0), -1000);
	eq(R.underdog(r), 0);
});

test('only the underdog picks the game', () => {
	const r = room(3);
	r.seats[1].stack = 500;
	r.seats[2].stack = 1500;
	throws(() => R.switchGame(r, 'dice', 0), 'the host cannot pick while there is an underdog');
	R.switchGame(r, 'dice', 1);
	eq(r.current, 'dice');
	ok(R.viewFor(r, 1).canSwitch);
	ok(!R.viewFor(r, 0).canSwitch);
});

test('an away underdog hands the pick back to the host', () => {
	const r = room(3);
	r.seats[1].stack = 500;
	r.seats[2].stack = 1500;
	R.disconnect(r, 1);
	eq(R.picker(r), 0);
});

test('a Double Round doubles one deal, once per game', () => {
	const r = room(3);
	r.seats[1].stack = 500;
	r.seats[2].stack = 1500;
	throws(() => R.callDouble(r, 0), 'only the underdog');
	R.callDouble(r, 1);
	throws(() => R.callDouble(r, 1), 'only once');
	R.deal(r);
	const h = r.games.poker.hand;
	eq(r.seats[h.bbSeat].total, 40);
	ok(R.viewFor(r, 0).double.on);
	// Fold it out; the next hand is back to normal.
	while (P.handLive(r.games.poker)) R.action(r, r.games.poker.hand.toAct, { game: 'poker', move: 'fold' });
	R.deal(r);
	eq(r.seats[r.games.poker.hand.bbSeat].total, 20);
	ok(!R.viewFor(r, 1).double.canCall, 'used for this game');
	while (P.handLive(r.games.poker)) R.action(r, r.games.poker.hand.toAct, { game: 'poker', move: 'fold' });
	R.switchGame(r, 'stud', R.picker(r));
	ok(R.viewFor(r, R.underdog(r)).double.canCall, 'a new game gives a new Double Round');
});

test('chips in play count toward the standings', () => {
	const r = room(2);
	R.switchGame(r, 'dice');
	R.deal(r);
	R.action(r, 0, { game: 'dice', move: 'stake', amount: 300 });
	eq(R.net(r, 0), 0, 'the line bet is still yours');
	eq(R.standings(r).map((p) => p.net), [0, 0]);
});

test('the night ends between hands and keeps the records', () => {
	const r = room(2);
	R.deal(r);
	throws(() => R.endNight(r), 'not mid-hand');
	while (P.handLive(r.games.poker)) R.action(r, r.games.poker.hand.toAct, { game: 'poker', move: 'fold' });
	eq(r.stats.biggestPot.amount, 30);
	R.endNight(r);
	const v = R.viewFor(r, 1);
	ok(v.ended);
	ok(!v.canDeal);
	throws(() => R.deal(r));
	R.resumeNight(r);
	ok(R.viewFor(r, 0).canDeal);
});

await report();
