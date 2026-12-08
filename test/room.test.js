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

await report();
