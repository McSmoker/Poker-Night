// Street Dice tests. Run: gjs -m test/dice.test.js
import * as D from '../js/dice.js';
import { test, eq, ok, throws, report } from './harness.js';

// rolls: the dice in order, e.g. [3, 4] then [5, 5]; rand(6) + 1 gives each die.
function table(stacks, rolls = []) {
	const queue = rolls.flat().map((x) => x - 1);
	const g = D.newDice({ rand: () => {
		if (!queue.length) throw new Error('out of rigged dice');
		return queue.shift();
	} });
	stacks.forEach((st, i) => (g.seats[i] = { id: 'id' + i, name: 'P' + i, stack: st, connected: true, sittingOut: false, buyins: 1 }));
	return g;
}
const stacks = (g) => g.seats.filter(Boolean).map((s) => s.stack);

test('natural on the come-out: the shooter takes the faders\' bets', () => {
	const g = table([1000, 1000, 1000], [[3, 4]]);
	D.startRound(g);
	eq(g.r.shooter, 0);
	D.act(g, 0, 'stake', 100);
	D.act(g, 1, 'fade', 60);
	D.act(g, 2, 'fade', 40);
	eq(g.r.phase, 'roll', 'fully covered: the roll goes ahead');
	D.act(g, 0, 'roll');
	eq(stacks(g), [1100, 940, 960]);
	eq(g.r.result.win, true);
	eq(g.shooter, 0, 'the shooter keeps the dice');
});

test('uncovered money goes back; passing ends the betting early', () => {
	const g = table([1000, 1000, 1000], [[1, 1]]);
	D.startRound(g);
	D.act(g, 0, 'stake', 100);
	D.act(g, 1, 'fade', 30);
	D.act(g, 2, 'pass');
	eq(g.r.line, 30);
	eq(g.seats[0].stack, 970);
	D.act(g, 0, 'roll'); // 2: craps
	eq(stacks(g), [970, 1030, 1000]);
	eq(g.shooter, 0, 'craps on the come-out keeps the dice');
});

test('a point, then a seven-out: faders win and the dice move on', () => {
	const g = table([1000, 1000, 1000], [[2, 4], [5, 4], [3, 4]]);
	D.startRound(g);
	D.act(g, 0, 'stake', 50);
	D.act(g, 1, 'fade', 50);
	D.act(g, 0, 'roll');
	eq(g.r.point, 6);
	D.act(g, 0, 'roll');
	eq(g.r.phase, 'roll', '9 does nothing');
	D.act(g, 0, 'roll');
	eq(stacks(g), [950, 1050, 1000]);
	eq(g.r.result.sevenOut, true);
	eq(g.shooter, 1);
});

test('making the point wins', () => {
	const g = table([1000, 1000], [[4, 4], [6, 2]]);
	D.startRound(g);
	D.act(g, 0, 'stake', 20);
	D.act(g, 1, 'fade', 20);
	D.act(g, 0, 'roll');
	D.act(g, 0, 'roll');
	eq(stacks(g), [1020, 980]);
	eq(g.streak, 1);
});

test('nobody fades: the bet goes back and nothing is rolled', () => {
	const g = table([1000, 1000]);
	D.startRound(g);
	D.act(g, 0, 'stake', 100);
	D.act(g, 1, 'pass');
	eq(g.r.phase, 'done');
	eq(stacks(g), [1000, 1000]);
});

test('bets are checked: minimum, stacks, turns', () => {
	const g = table([1000, 50]);
	D.startRound(g);
	throws(() => D.act(g, 0, 'stake', 19));
	throws(() => D.act(g, 1, 'stake', 100), 'only the shooter stakes');
	D.act(g, 0, 'stake', 200);
	throws(() => D.act(g, 1, 'fade', 51), 'not more than your stack');
	throws(() => D.act(g, 0, 'roll'), 'no rolling during the betting');
	D.act(g, 1, 'fade', 50);
	eq(g.r.line, 50);
});

test('timeouts: no bet passes the dice, betting closes, the dice roll themselves', () => {
	const g = table([1000, 1000, 1000], [[5, 6]]);
	D.startRound(g);
	D.timeout(g);
	eq(g.r.phase, 'done');
	eq(g.shooter, 1);
	D.startRound(g);
	D.act(g, 1, 'stake', 40);
	D.act(g, 2, 'fade', 10);
	D.timeout(g); // seat 0 never answered
	eq(g.r.phase, 'roll');
	D.timeout(g);
	eq(stacks(g), [1000, 1010, 990]);
});

test('no clock: once someone bets against them, the shooter may roll without waiting', () => {
	const g = table([1000, 1000, 1000], [[5, 6]]);
	D.startRound(g);
	D.act(g, 0, 'stake', 100);
	eq(D.legalMoves(g, 0), null, 'nothing covered yet: wait');
	D.act(g, 1, 'fade', 40);
	eq(D.legalMoves(g, 0), { close: true });
	D.act(g, 0, 'close');
	eq(g.r.phase, 'roll');
	eq(g.r.line, 40);
	eq(D.legalMoves(g, 2), null, 'betting is closed');
	D.act(g, 0, 'roll');
	eq(stacks(g), [1040, 960, 1000]);
});

test('a shooter who leaves mid-roll: the dice finish the round', () => {
	const g = table([1000, 1000], [[2, 2], [1, 1], [3, 4]]);
	D.startRound(g);
	D.act(g, 0, 'stake', 100);
	D.act(g, 1, 'fade', 100);
	D.act(g, 0, 'roll');
	g.seats[0].connected = false;
	D.leave(g, 0);
	eq(g.r.phase, 'done');
	eq(stacks(g), [900, 1100]);
});

test('a shooter who leaves during the betting: every bet goes back', () => {
	const g = table([1000, 1000, 1000]);
	D.startRound(g);
	D.act(g, 0, 'stake', 100);
	D.act(g, 1, 'fade', 60);
	g.seats[0].connected = false;
	D.leave(g, 0);
	eq(stacks(g), [1000, 1000, 1000]);
	eq(g.shooter, 1);
});

test('the shooter needs the minimum; the dice skip players who can\'t', () => {
	const g = table([10, 1000, 1000]);
	ok(D.canDeal(g));
	D.startRound(g);
	eq(g.r.shooter, 1);
	g.mult = 2;
	g.r = null;
	g.seats[1].stack = 30;
	D.startRound(g);
	eq(g.r.shooter, 2, 'a Double Round needs 40');
});

test('views: what each player may do', () => {
	const g = table([1000, 1000]);
	D.startRound(g);
	eq(D.viewFor(g, 0).legal, { stake: { min: 20, max: 1000 } });
	eq(D.viewFor(g, 1).legal, null);
	D.act(g, 0, 'stake', 300);
	eq(D.viewFor(g, 1).legal, { fade: { min: 1, max: 300 }, pass: true });
	eq(D.viewFor(g, 1).round.waiting, [1]);
});

test('random play keeps every chip (3000 rounds)', () => {
	let seed = 99;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const rand = (n) => Math.floor(rnd() * n);
	for (let t = 0; t < 10; t++) {
		const n = 2 + (t % 7);
		const g = D.newDice({ rand });
		for (let i = 0; i < n; i++) g.seats[i] = { id: i, name: 'P' + i, stack: 1 + rand(800), connected: true, sittingOut: false, buyins: 1 };
		let total = D.totalChips(g);
		for (let round = 0; round < 300; round++) {
			for (const s of g.seats) if (s && s.stack < 20) {
				s.stack += 1000;
				total += 1000;
			}
			D.startRound(g);
			let steps = 0;
			while (D.roundLive(g)) {
				const r = g.r;
				if (rnd() < 0.05) D.timeout(g);
				else if (r.phase === 'stake') D.act(g, r.shooter, 'stake', 20 + rand(g.seats[r.shooter].stack - 19));
				else if (r.phase === 'fade') {
					const i = r.faders.find((j) => !r.acted.includes(j));
					const L = D.legalMoves(g, i);
					if (L.fade && rnd() < 0.7) D.act(g, i, 'fade', 1 + rand(L.fade.max));
					else D.act(g, i, 'pass');
				} else D.act(g, r.shooter, 'roll');
				eq(D.totalChips(g), total, 'chips conserved mid-round');
				ok(++steps < 500, 'round must end');
			}
			eq(D.totalChips(g), total, `chips conserved (table ${t}, round ${round})`);
			ok(g.seats.every((s) => !s || s.stack >= 0), 'no negative stacks');
		}
	}
});

await report();
