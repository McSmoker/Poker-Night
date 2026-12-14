// Back to the Table: loans, gambles, debts and crime. Run: gjs -m test/bank.test.js
import * as R from '../js/room.js';
import * as P from '../js/poker.js';
import * as B from '../js/bank.js';
import { test, eq, ok, throws, report } from './harness.js';
const ALL = ['poker', 'stud', 'dice']; // Hold'em is off the floor, but its table is handy for tests

// rolls: the numbers room.rand returns, in order (then 0).
function room(stacks, rolls = []) {
	const r = R.newRoom({ tables: ALL, rand: () => (rolls.length ? rolls.shift() : 0) });
	stacks.forEach((n, i) => {
		R.addPlayer(r, 'id' + i, 'P' + i);
		r.seats[i].stack = n;
	});
	return r;
}

// One "hand" outside any game: change stacks, then settle.
function hand(r, changes) {
	B.markRound(r);
	for (const [i, n] of Object.entries(changes)) r.seats[i].stack += n;
	B.settleRound(r);
}

test('the broke menu is only for players at 0', () => {
	const r = room([0, 1000, 1000]);
	ok(B.broke(r, 0));
	ok(!B.broke(r, 1));
	throws(() => B.bankLoan(r, 1, 100), 'you still have chips');
	ok(R.viewFor(r, 0).bank.me.broke);
});

test('the bank lends up to half the cash in circulation, loaned chips not counted', () => {
	const r = room([0, 1000, 1000]);
	eq(B.bankMax(r), 1000);
	throws(() => B.bankLoan(r, 0, 1001));
	B.bankLoan(r, 0, 1000);
	eq(r.seats[0].stack, 1000);
	eq(B.loaned(r.seats[0]), 1000);
	eq(r.seats[0].loan.owed, 1500, '50% interest');
	eq(B.bankMax(r), 1000, 'the loan does not raise the limit');
});

test('losses come out of loaned chips first; wins are cash', () => {
	const r = room([0, 2000, 2000]);
	B.bankLoan(r, 0, 1000);
	hand(r, { 0: -300, 1: 300 });
	eq(B.loaned(r.seats[0]), 700);
	eq(B.cash(r.seats[0]), 0);
	hand(r, { 0: 500, 1: -500 });
	eq(B.loaned(r.seats[0]), 700, 'a win leaves the loaned chips alone');
	eq(B.cash(r.seats[0]), 500);
});

test('getting your own bet back is not a win', () => {
	const r = room([0, 2000]);
	B.bankLoan(r, 0, 1000);
	// bet 1,000 of loaned chips, everyone folds, the pot (your bet plus 30) comes back
	hand(r, { 0: 30, 1: -30 });
	eq(B.loaned(r.seats[0]), 1000);
	eq(B.cash(r.seats[0]), 30);
});

test('while a hand runs, bets come out of loaned chips first', () => {
	const r = room([0, 2000]);
	B.bankLoan(r, 0, 1000);
	hand(r, { 0: 200, 1: -200 }); // 200 cash, 1,000 loaned
	B.markRound(r);
	r.seats[0].stack -= 300; // bets on the felt
	eq(B.loaned(r.seats[0]), 700, 'the bet shows as spent from the loan');
	eq(B.cash(r.seats[0]), 200, 'cash is untouched');
	r.seats[0].stack -= 800;
	eq(B.loaned(r.seats[0]), 0);
	eq(B.cash(r.seats[0]), 100, 'past the loan, bets come from cash');
	r.seats[0].stack += 1100; // the pot comes back
	eq(B.loaned(r.seats[0]), 1000);
	B.settleRound(r);
	eq(B.loaned(r.seats[0]), 1000);
	eq(B.cash(r.seats[0]), 200);
});

test('the loan is due when the loaned chips are gone: paid from cash', () => {
	const r = room([0, 4000]);
	B.bankLoan(r, 0, 1000);
	hand(r, { 0: 2000, 1: -2000 });
	hand(r, { 0: -1000, 1: 1000 });
	eq(r.seats[0].loan, null);
	eq(r.seats[0].stack, 500, '2,000 won, 1,500 paid back');
	eq(r.seats[0].debts, []);
});

test("what cash can't cover becomes a debt", () => {
	const r = room([0, 4000]);
	B.bankLoan(r, 0, 1000);
	hand(r, { 0: 200, 1: -200 });
	hand(r, { 0: -1000, 1: 1000 });
	eq(r.seats[0].loan, null);
	eq(r.seats[0].stack, 0);
	eq(r.seats[0].debts, [{ to: 'bank', amount: 1300 }]);
	eq(R.net(r, 0), -1000 - 1300);
});

test('paying early: from cash only, and the rest of the loaned chips become yours', () => {
	const r = room([0, 4000]);
	B.bankLoan(r, 0, 1000);
	throws(() => B.payEarly(r, 0), 'no cash yet');
	hand(r, { 0: 600, 1: -600 });
	B.payEarly(r, 0);
	eq(r.seats[0].loan.owed, 900);
	eq(r.seats[0].stack, 1000);
	hand(r, { 0: 900, 1: -900 });
	B.payEarly(r, 0);
	eq(r.seats[0].loan, null);
	eq(r.seats[0].stack, 1000);
	eq(B.cash(r.seats[0]), 1000);
});

test('debts take 5% each of every win, oldest first, capped at half', () => {
	const r = room([1000, 1000, 5000]);
	r.seats[0].debts = [{ to: 'P1', amount: 100 }, { to: 'bank', amount: 1000 }];
	hand(r, { 0: 1000, 2: -1000 });
	eq(r.seats[0].stack, 1900);
	eq(r.seats[1].stack, 1050, 'the friend gets their cut');
	eq(r.seats[0].debts, [{ to: 'P1', amount: 50 }, { to: 'bank', amount: 950 }]);
	r.bank.settings.garnish = 0.4;
	hand(r, { 0: 100, 2: -100 });
	eq(r.seats[0].debts, [{ to: 'P1', amount: 10 }, { to: 'bank', amount: 940 }], '40 + 10: the cap stops at 50');
});

test('a gamble won: pay back only part, keep the rest', () => {
	const r = room([0, 4000]);
	B.bankGamble(r, 0, 1000, 0); // pay back 250 before losing 250
	hand(r, { 0: -200, 1: 200 });
	ok(r.seats[0].loan, 'still running');
	hand(r, { 0: 300, 1: -300 });
	eq(r.seats[0].loan, null);
	eq(r.seats[0].stack, 1100 - 250);
	eq(B.cash(r.seats[0]), 850);
});

test('a gamble missed: you owe one and a half times the loan', () => {
	const r = room([0, 4000]);
	B.bankGamble(r, 0, 1000, 1); // pay back 500 before losing 500
	hand(r, { 0: -600, 1: 600 });
	eq(r.seats[0].loan.kind, 'loan');
	eq(r.seats[0].loan.owed, 1500);
	hand(r, { 0: -400, 1: 400 });
	eq(r.seats[0].debts, [{ to: 'bank', amount: 1500 }]);
});

test('owing more than 3× the start stack: no loans, no asks, only crime', () => {
	const r = room([0, 4000, 1000]);
	r.seats[0].debts = [{ to: 'bank', amount: 3001 }];
	ok(B.overLimit(r, 0));
	throws(() => B.bankLoan(r, 0, 100), 'bank');
	throws(() => B.bankGamble(r, 0, 100, 0), 'gamble');
	throws(() => B.askTable(r, 0, 100), 'ask');
	ok(B.bankView(r, 0).me.overLimit);
	B.tryCrime(r, 0, 0);
	r.seats[0].debts = [{ to: 'bank', amount: 3000 }];
	ok(!B.overLimit(r, 0), 'exactly 3× is still fine');
});

test('saying No to an ask: it shows, and takes back your offer', () => {
	const r = room([0, 1000, 1000]);
	B.askTable(r, 0, 300);
	B.makeOffer(r, 1, 0, { amount: 100, rate: 0.1 });
	B.declineAsk(r, 1, 0);
	B.declineAsk(r, 2, 0);
	eq(B.bankView(r, 0).requests[0].no, [1, 2]);
	eq(r.bank.offers, []);
	B.forgetSeat(r, 2);
	eq(B.bankView(r, 0).requests[0].no, [1]);
});

test('asking the table: offers, accepting, and the lender keeps at least 1', () => {
	const r = room([0, 1000, 1000]);
	throws(() => B.makeOffer(r, 1, 0, { amount: 100, rate: 0.1 }), 'nobody asked');
	B.askTable(r, 0, 800);
	throws(() => B.makeOffer(r, 1, 0, { amount: 1000, rate: 0.1 }), 'must leave 1');
	const a = B.makeOffer(r, 1, 0, { amount: 800, rate: 0.15 });
	const b = B.makeOffer(r, 2, 0, { amount: 500, gamble: 2 });
	eq(R.viewFor(r, 0).bank.offers.length, 2);
	eq(R.viewFor(r, 2).bank.offers.length, 1, 'you only see your own offers');
	B.acceptOffer(r, 0, a);
	eq(r.seats[1].stack, 200);
	eq(r.seats[0].stack, 800);
	eq(r.seats[0].loan.owed, 920);
	eq(r.bank.offers, [], 'the other offers are gone');
	eq(r.bank.requests, {});
	ok(b);
	eq(R.net(r, 1), 120, 'the lender counts what they are owed');
});

test('a friend gets repaid, or garnishes the debt', () => {
	const r = room([0, 1000, 3000]);
	B.askTable(r, 0, 500);
	B.acceptOffer(r, 0, B.makeOffer(r, 1, 0, { amount: 500, rate: 0.2 }));
	hand(r, { 0: 100, 2: -100 });
	hand(r, { 0: -500, 2: 500 });
	eq(r.seats[1].stack, 600, 'paid the 100 it could');
	eq(r.seats[0].debts, [{ to: 'P1', amount: 500 }]);
	hand(r, { 0: 1000, 2: -1000 });
	eq(r.seats[1].stack, 650);
});

test("a friend's gamble pays the friend", () => {
	const r = room([0, 1000, 3000]);
	B.askTable(r, 0, 400);
	B.acceptOffer(r, 0, B.makeOffer(r, 1, 0, { amount: 400, gamble: 0 }));
	hand(r, { 0: 100, 2: -100 });
	eq(r.seats[0].loan, null);
	eq(r.seats[1].stack, 700);
});

test('crime: chips, or jail for 1 to 5 minutes', () => {
	const r = room([0, 0, 1000], [100, 20, 999, 240]);
	const won = B.tryCrime(r, 0, 0);
	eq(won, { kind: 'job', ok: true, amount: 300, cut: 0 });
	eq(r.seats[0].stack, 300);
	const lost = B.tryCrime(r, 1, 0);
	eq(lost, { kind: 'job', ok: false, ms: 300000 });
	ok(!B.broke(r, 1, 299999), 'in jail');
	throws(() => B.bankLoan(r, 1, 10, 1000));
	eq(B.nextRelease(r, 0), 300000);
	ok(B.broke(r, 1, 300000), 'out again');
	const mine = (i) => B.bankView(r, i, 0).crimes.map(({ ok, amount, ms }) => ({ ok, amount, ms }));
	eq(mine(0), [{ ok: true, amount: 300, ms: undefined }], 'each player sees their own jobs, to play them out');
	eq(mine(1), [{ ok: false, amount: undefined, ms: 300000 }]);
	eq(mine(2), []);
});

test('crime opens up: a lookout after one job, pickpocketing after two', () => {
	const r = room([0, 0, 1000], [999, 0, 100, 0, 0]);
	throws(() => B.tryCrime(r, 0, 0, true), 'no lookout before a first job');
	throws(() => B.pickpocket(r, 0, 2, 0), 'no pickpocketing yet');
	B.tryCrime(r, 0, 0); // 999: caught, jail for 1 minute
	ok(R.viewFor(r, 0, 60000).bank.me.lookout);
	const job = B.tryCrime(r, 0, 60000, true); // 100 < 550: away with 100 + 0 = 100, the lookout keeps 30
	eq(job, { kind: 'lookout', ok: true, amount: 70, cut: 30 });
	r.seats[0].stack = 0;
	const v = R.viewFor(r, 0, 60000).bank.me;
	ok(v.pick);
	eq(v.pickable, [2], 'only someone with cash');
	const got = B.pickpocket(r, 0, 2, 60000); // 0 < 400: lifts 10% of 1000
	eq(got, { kind: 'pick', ok: true, amount: 100, victim: 'P2' });
	eq([r.seats[0].stack, r.seats[2].stack], [100, 900]);
	ok(R.viewFor(r, 2).news.some((n) => n.kind === 'picked' && n.amount === 100), 'the victim notices');
	ok(!R.viewFor(r, 1).news.length, 'nobody else does');
	throws(() => B.pickpocket(r, 0, 2, 60000), 'only when broke');
});

test('a lookout halves the sentence; a caught pickpocket goes to jail', () => {
	const r = room([0, 0, 1000], [0, 0, 999, 240, 999, 240]);
	B.tryCrime(r, 0, 0); // got away
	r.seats[0].stack = 0;
	eq(B.tryCrime(r, 0, 0, true), { kind: 'lookout', ok: false, ms: 150000 });
	const caught = B.pickpocket(r, 0, 2, 150000);
	eq(caught, { kind: 'pick', ok: false, ms: 300000, victim: 'P2' });
	eq(r.seats[2].stack, 1000);
	ok(B.jailed(r.seats[0], 150001));
});

test('a real hand: the loan burns with the loss, and the room settles at the next deal', () => {
	const r = room([0, 2000, 2000]);
	B.bankLoan(r, 0, 1000);
	for (const i of [0, 1, 2]) R.sit(r, i, 'poker');
	R.deal(r, 'poker');
	const g = R.table(r, 'poker').g;
	while (P.handLive(g)) R.action(r, g.hand.toAct, { move: g.hand.toAct === 0 ? 'fold' : P.legalMoves(g, g.hand.toAct).check ? 'check' : 'call' });
	R.tidy(r);
	eq(B.loaned(r.seats[0]), r.seats[0].stack, 'still all loaned chips');
	ok(r.seats[0].stack <= 1000);
});

test('random friend loans keep every chip, and loaned chips never exceed the stack', () => {
	let seed = 99;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const rand = (n) => Math.floor(rnd() * n);
	const r = R.newRoom({ tables: ALL, rand, bank: { limit: Infinity } }); // lend without limit
	for (let i = 0; i < 4; i++) {
		R.addPlayer(r, 'id' + i, 'P' + i);
		R.sit(r, i, 'poker');
	}
	const g = R.table(r, 'poker').g;
	let loans = 0;
	const total = () => r.seats.reduce((t, s) => t + (s ? s.stack : 0), 0);
	for (let h = 0; h < 300; h++) {
		R.tidy(r);
		for (let i = 0; i < 4; i++) {
			if (!B.broke(r, i)) continue;
			const lender = [0, 1, 2, 3].filter((j) => j !== i).sort((a, b) => B.cash(r.seats[b]) - B.cash(r.seats[a]))[0];
			if (B.cash(r.seats[lender]) < 3) continue;
			B.askTable(r, i, 100);
			const amount = 1 + rand(Math.min(600, B.cash(r.seats[lender]) - 2));
			loans++;
			B.acceptOffer(r, i, B.makeOffer(r, lender, i, rnd() < 0.5 ? { amount, rate: rand(100) / 100 } : { amount, gamble: rand(3) }));
		}
		if (!P.canDeal(g)) break;
		R.deal(r, 'poker');
		let steps = 0;
		while (P.handLive(g)) {
			const i = g.hand.toAct;
			const L = P.legalMoves(g, i);
			const x = rnd();
			if (L.raise && x < 0.25) R.action(r, i, { move: 'raise', amount: L.raise.min + rand(L.raise.max - L.raise.min + 1) });
			else if (x < 0.4 && !L.check) R.action(r, i, { move: 'fold' });
			else R.action(r, i, { move: L.check ? 'check' : 'call' });
			ok(++steps < 500);
		}
		R.tidy(r);
		eq(total(), 4000, `chips conserved (hand ${h})`);
		for (const s of r.seats.filter(Boolean)) {
			ok(s.stack >= 0 && B.loaned(s) <= s.stack, 'loaned within the stack');
			ok(s.debts.every((d) => d.amount > 0));
		}
	}
	ok(loans > 10, `loans were taken (${loans})`);
});

report();
