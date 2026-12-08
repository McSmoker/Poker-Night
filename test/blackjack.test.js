// Blackjack rules tests. Run: gjs -m test/blackjack.test.js
import * as B from '../js/blackjack.js';
import { parseCard } from '../js/poker.js';
import { test, eq, ok, throws, report } from './harness.js';

const C = (s) => s.split(' ').map(parseCard);

// Seats with the given stacks, all connected.
function table(stacks) {
	const g = B.newBlackjack();
	stacks.forEach((st, i) => (g.seats[i] = { id: 'id' + i, name: 'P' + i, stack: st, connected: true, sittingOut: false }));
	return g;
}

// Deals with players' first cards, dealer up, players' second cards, dealer hole, then `rest` in order.
// hands: one 'Xx Yy' string per betting player, in seat order.
function shoeFor(hands, dealer, rest = '') {
	const hs = hands.map(C);
	const d = C(dealer);
	const out = [];
	for (let k = 0; k < 2; k++) {
		for (const h of hs) out.push(h[k]);
		out.push(d[k]);
	}
	return [...out, ...(rest ? C(rest) : [])];
}

const stack = (g, i) => g.seats[i].stack;

test('totals count aces as 1 or 11', () => {
	eq(B.handTotal(C('Ah 6c')), { total: 17, soft: true });
	eq(B.handTotal(C('Ah 6c Tc')), { total: 17, soft: false });
	eq(B.handTotal(C('Ah Ad 9c')), { total: 21, soft: true });
	eq(B.handTotal(C('Kh Qd 5c')).total, 25);
	ok(B.isBlackjack(C('As Jd')));
	ok(!B.isBlackjack(C('7s 7d 7c')));
});

test('bets come off the stack and can be changed or taken back', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	eq(stack(g, 0), 900);
	B.placeBet(g, 0, 40);
	eq(stack(g, 0), 960);
	B.placeBet(g, 0, 0);
	eq(stack(g, 0), 1000);
	throws(() => B.placeBet(g, 0, 5), 'below minimum');
	throws(() => B.placeBet(g, 0, 501), 'above maximum');
	g.seats[0].stack = 50;
	throws(() => B.placeBet(g, 0, 60), 'more than the stack');
});

test('stand and win pays even money', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['Th 9h'], 'Tc 7d') });
	eq(B.legalMoves(g, 0).hit, true);
	B.act(g, 0, 'stand');
	eq(g.round.phase, 'done');
	eq(g.round.hands[0].result, 'Win');
	eq(stack(g, 0), 1100);
});

test('blackjack pays 3:2 and skips the turn', () => {
	const g = table([1000, 1000]);
	B.placeBet(g, 0, 100);
	B.placeBet(g, 1, 100);
	B.deal(g, { shoe: shoeFor(['As Kd', 'Th 8h'], '9c 7d', 'Ts') });
	eq(g.round.turn, 1, 'P0 has blackjack, P1 to act');
	B.act(g, 1, 'stand');
	eq(g.round.hands[0].result, 'Blackjack');
	eq(stack(g, 0), 1150);
	eq(g.round.hands[1].result, 'Win', 'dealer draws to 26 and busts');
});

test('dealer blackjack ends the round at once; player blackjack pushes', () => {
	const g = table([1000, 1000]);
	B.placeBet(g, 0, 100);
	B.placeBet(g, 1, 100);
	B.deal(g, { shoe: shoeFor(['As Kd', 'Th 9h'], 'Ac Kc') });
	eq(g.round.phase, 'done');
	eq(g.round.hands[0].result, 'Push');
	eq(g.round.hands[1].result, 'Lose');
	eq([stack(g, 0), stack(g, 1)], [1000, 900]);
});

test('bust loses and the dealer does not draw when everyone busted', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 50);
	B.deal(g, { shoe: shoeFor(['Th 6h'], 'Tc 5d', 'Ks 2c') });
	B.act(g, 0, 'hit');
	eq(g.round.hands[0].result, 'Bust');
	eq(g.round.dealer.length, 2, 'dealer stays on 15');
	eq(stack(g, 0), 950);
});

test('dealer hits to 17 and stands on soft 17', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['Th 8h'], '2c 4d', 'Ah') });
	B.act(g, 0, 'stand');
	eq(B.handTotal(g.round.dealer), { total: 17, soft: true });
	eq(g.round.hands[0].result, 'Win');
});

test('push returns the bet', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['Th 8h'], '9c 9d') });
	B.act(g, 0, 'stand');
	eq(g.round.hands[0].result, 'Push');
	eq(stack(g, 0), 1000);
});

test('double takes one card and doubles the bet', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['5h 6h'], 'Tc 7d', 'Ts') });
	B.act(g, 0, 'double');
	const h = g.round.hands[0];
	eq([h.bet, h.cards.length, h.result], [200, 3, 'Win']);
	eq(stack(g, 0), 1200);
});

test('cannot double without the chips', () => {
	const g = table([150]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['5h 6h'], 'Tc 7d') });
	eq(B.legalMoves(g, 0).double, false);
	throws(() => B.act(g, 0, 'double'));
});

test('split plays two hands, each with its own bet', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['8h 8d'], 'Tc 7d', '3s Ts Kc') });
	ok(B.legalMoves(g, 0).split);
	B.act(g, 0, 'split');
	eq(g.round.hands.length, 2);
	eq(stack(g, 0), 800);
	eq(g.round.hands[0].cards, C('8h 3s'));
	eq(g.round.hands[1].cards, C('8d Ts'));
	B.act(g, 0, 'hit'); // 8 3 K = 21, stands itself
	eq(g.round.turn, 1);
	B.act(g, 0, 'stand'); // 18
	eq(g.round.hands.map((h) => h.result), ['Win', 'Win']);
	eq(stack(g, 0), 1200);
});

test('split aces get one card each; 21 after a split is not blackjack', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['Ah As'], 'Tc 8d', 'Kd 5c') });
	B.act(g, 0, 'split');
	eq(g.round.phase, 'done', 'both ace hands finish at once');
	eq(g.round.hands.map((h) => h.result), ['Win', 'Lose']);
	eq(stack(g, 0), 1000, '21 pays 1:1, not 3:2');
});

test('only the player whose turn it is may act', () => {
	const g = table([1000, 1000]);
	B.placeBet(g, 0, 100);
	B.placeBet(g, 1, 100);
	B.deal(g, { shoe: shoeFor(['Th 6h', 'Th 7h'], 'Tc 7d') });
	eq(B.legalMoves(g, 1), null);
	throws(() => B.act(g, 1, 'hit'));
	throws(() => B.placeBet(g, 0, 50), 'no betting during a round');
});

test('a player who leaves mid-turn stands and gets their pending bet back', () => {
	const g = table([1000, 1000]);
	B.placeBet(g, 0, 100);
	B.placeBet(g, 1, 100);
	B.deal(g, { shoe: shoeFor(['Th 6h', 'Th 7h'], 'Tc 7d') });
	g.seats[0].connected = false;
	B.blackjackGame.leave(g, 0);
	eq(g.round.turn, 1);
	const g2 = table([1000]);
	B.placeBet(g2, 0, 100);
	g2.seats[0].connected = false;
	B.blackjackGame.leave(g2, 0);
	eq(stack(g2, 0), 1000);
});

test('the dealer hole card is hidden until players are done', () => {
	const g = table([1000]);
	B.placeBet(g, 0, 100);
	B.deal(g, { shoe: shoeFor(['Th 6h'], 'Tc 7d') });
	const v = B.viewFor(g, 0);
	eq(v.round.dealer, [parseCard('Tc'), null]);
	eq(v.round.dealerTotal, null);
	B.act(g, 0, 'stand');
	eq(B.viewFor(g, 0).round.dealer.length, 2);
	ok(B.viewFor(g, 0).round.dealer.every((c) => c != null));
});

test('auto deal waits for every active player to bet', () => {
	const g = table([1000, 1000, 5]);
	B.placeBet(g, 0, 100);
	ok(!B.allBetsIn(g));
	B.placeBet(g, 1, 100);
	ok(B.allBetsIn(g), 'P2 cannot cover the minimum, so is not waited for');
});

test('random rounds never leave a negative stack or a stuck turn (2000 rounds)', () => {
	let seed = 7;
	const rand = (n) => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return seed % n;
	};
	const g = table([1000, 1000, 1000, 1000]);
	for (let n = 0; n < 2000; n++) {
		g.seats.forEach((s, i) => {
			if (!s) return;
			if (s.stack < g.minBet) s.stack = 1000;
			B.placeBet(g, i, Math.min(s.stack, 10 + rand(20) * 10));
		});
		B.deal(g, { rand });
		for (let guard = 0; B.roundLive(g); guard++) {
			ok(guard < 100, 'round finishes');
			const i = g.round.hands[g.round.turn].seat;
			const L = B.legalMoves(g, i);
			const moves = ['hit', 'stand', ...(L.double ? ['double'] : []), ...(L.split ? ['split'] : [])];
			B.act(g, i, moves[rand(moves.length)]);
		}
		ok(g.seats.every((s) => !s || s.stack >= 0), 'no negative stacks');
		ok(g.round.hands.every((h) => h.result), 'every hand settled');
	}
});

await report();
