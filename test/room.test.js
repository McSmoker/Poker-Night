// Room tests: shared chips and switching games. Run: gjs -m test/room.test.js
import * as R from '../js/room.js';
import * as P from '../js/poker.js';
import { test, eq, ok, throws, report } from './harness.js';

function room(n) {
	const r = R.newRoom();
	for (let i = 0; i < n; i++) R.addPlayer(r, 'id' + i, 'P' + i);
	return r;
}

test('starts on blackjack with everyone at the start stack', () => {
	const r = room(2);
	eq(r.current, 'blackjack');
	eq(r.seats.filter(Boolean).map((s) => s.stack), [1000, 1000]);
});

test('chips won at blackjack carry into poker and back', () => {
	const r = room(2);
	R.action(r, 0, { game: 'blackjack', move: 'bet', amount: 100 });
	eq(r.seats[0].stack, 900);
	R.switchGame(r, 'poker');
	eq(r.seats[0].stack, 1000, 'pending bet refunded on switch');
	r.seats[0].stack = 1234;
	P.startHand(r.games.poker);
	R.action(r, r.games.poker.hand.toAct, { game: 'poker', move: 'fold' });
	const after = r.seats.map((s) => s && s.stack);
	R.switchGame(r, 'blackjack');
	eq(r.seats.map((s) => s && s.stack), after);
	R.switchGame(r, 'poker');
	eq(r.games.poker.hand, null, 'old poker hand cleared');
	ok(r.seats.filter(Boolean).every((s) => s.hole.length === 0));
});

test("can't switch in the middle of a hand", () => {
	const r = room(2);
	R.action(r, 0, { game: 'blackjack', move: 'bet', amount: 100 });
	R.switchGame(r, 'poker');
	P.startHand(r.games.poker);
	throws(() => R.switchGame(r, 'blackjack'));
	R.switchGame(r, 'poker'); // staying on the same game is fine
});

test('actions for a game that is not on are refused', () => {
	const r = room(2);
	throws(() => R.action(r, 0, { game: 'poker', move: 'fold' }));
});

test('rejoining by name keeps the seat and chips across games', () => {
	const r = room(2);
	r.seats[1].stack = 777;
	R.disconnect(r, 1);
	R.switchGame(r, 'poker');
	eq(R.addPlayer(r, 'new-id', 'p1'), 1);
	eq(r.seats[1].stack, 777);
	ok(r.seats[1].connected);
});

test('a new player during poker gets clean hand fields', () => {
	const r = room(2);
	R.switchGame(r, 'poker');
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
	r.seats[1].stack = 15;
	R.action(r, 1, { game: 'blackjack', move: 'bet', amount: 10 });
	throws(() => R.rebuy(r, 1), 'not with a bet down');
});

test('sitting out at blackjack takes the bet back', () => {
	const r = room(1);
	R.action(r, 0, { game: 'blackjack', move: 'bet', amount: 200 });
	R.setSittingOut(r, 0, true);
	eq(r.seats[0].stack, 1000);
});

test('removing a seat clears its blackjack bet for the next player', () => {
	const r = room(2);
	R.action(r, 1, { game: 'blackjack', move: 'bet', amount: 200 });
	R.disconnect(r, 1);
	ok(R.removeSeat(r, 1));
	eq(r.games.blackjack.bets[1], 0);
	const i = R.addPlayer(r, 'x', 'Newbie');
	eq(i, 1);
	eq(r.seats[1].stack, 1000);
});

await report();
