// Back to the Table: loans, gambles, debts and crime. Run: gjs -m test/bank.test.js
import * as R from '../js/room.js';
import * as P from '../js/poker.js';
import * as B from '../js/bank.js';
import * as Bar from '../js/bar.js';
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
	eq(R.score(r, 0), 0, 'a debt never takes your score below 0');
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

test('owing more than 3× the start stack: no loans, no asks, crime still open', () => {
	const r = room([0, 4000, 1000]);
	r.seats[0].debts = [{ to: 'bank', amount: 3001 }];
	ok(B.overLimit(r, 0));
	throws(() => B.bankLoan(r, 0, 100), 'bank');
	throws(() => B.bankGamble(r, 0, 100, 0), 'gamble');
	throws(() => B.askTable(r, 0, 100), 'ask');
	ok(B.bankView(r, 0).me.overLimit);
	B.crime(r, 0, 'shoplift', null, 0);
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
	eq(R.score(r, 1), 200, 'what you are owed does not count: only bank and clean cash');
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

test('paid in full: only the lender hears of it', () => {
	const r = room([0, 1000, 3000]);
	B.askTable(r, 0, 500);
	B.acceptOffer(r, 0, B.makeOffer(r, 1, 0, { amount: 500, rate: 0.2 }));
	const paid = (i) => R.viewFor(r, i).news.filter((n) => n.kind === 'paid');
	hand(r, { 0: 700, 2: -700 });
	B.payEarly(r, 0);
	eq(paid(1).map((n) => [n.seat, n.what]), [[0, 'loan']]);
	eq(paid(0).length + paid(2).length, 0, 'nobody else sees it');
	// A debt garnished down to 0.
	const r2 = room([0, 1000, 30000]);
	B.askTable(r2, 0, 500);
	B.acceptOffer(r2, 0, B.makeOffer(r2, 1, 0, { amount: 500, rate: 0 }));
	hand(r2, { 0: -500, 2: 500 });
	eq(r2.seats[0].debts, [{ to: 'P1', amount: 500 }]);
	hand(r2, { 0: 10000, 2: -10000 });
	eq(r2.seats[0].debts, []);
	eq(R.viewFor(r2, 1).news.filter((n) => n.kind === 'paid').map((n) => n.what), ['debt']);
});

test("a friend's gamble pays the friend", () => {
	const r = room([0, 1000, 3000]);
	B.askTable(r, 0, 400);
	B.acceptOffer(r, 0, B.makeOffer(r, 1, 0, { amount: 400, gamble: 0 }));
	hand(r, { 0: 100, 2: -100 });
	eq(r.seats[0].loan, null);
	eq(r.seats[1].stack, 700);
});

test('crime needs empty pockets and pays dirty chips', () => {
	const r = room([0, 1000], [0, 3]); // works; take 20 + 3 × 10
	const got = B.crime(r, 0, 'shoplift', null, 0);
	eq([got.ok, got.amount, got.xp], [true, 50, 1]);
	eq([r.seats[0].stack, B.dirty(r.seats[0]), B.cash(r.seats[0])], [50, 50, 0]);
	eq(R.score(r, 0), 0, 'dirty money counts for nothing');
	eq(B.crimeBlock(r, 0, 0), '', 'dirty chips in hand are fine');
	eq(B.crimeBlock(r, 1, 0), 'Crime needs empty pockets: bank your cash first.');
	throws(() => B.crime(r, 1, 'shoplift', null, 0));
	B.deposit(r, 1, 'all');
	eq([r.seats[1].stack, B.banked(r.seats[1]), R.score(r, 1)], [0, 1000, 1000], 'banked money counts');
	eq(B.crimeBlock(r, 1, 0), '');
	ok(!B.broke(r, 1), 'with money in the bank you are not broke');
	throws(() => B.bankLoan(r, 1, 100), 'take it out first');
	throws(() => B.deposit(r, 0, 50), 'the bank takes clean cash only');
	B.withdraw(r, 1, 300);
	eq([r.seats[1].stack, B.banked(r.seats[1])], [300, 700]);
});

test('the ladder: XP for crimes that work, levels open crimes', () => {
	const r = room([0], [0, 0, 999, 0]);
	throws(() => B.crime(r, 0, 'bankburg', null, 0), 'Goon first');
	B.crime(r, 0, 'shoplift', null, 0);
	B.crime(r, 0, 'shoplift', null, 0); // caught: no XP
	eq(B.xpOf(r.seats[0]), 1);
	eq(r.seats[0].jobs, 2);
	r.seats[0].xp = 14;
	r.seats[0].jailUntil = 0;
	r.rand = () => 0;
	const up = B.crime(r, 0, 'shoplift', null, 0);
	eq(up.levelUp, 'Goon');
	eq(B.levelOf(15), 1);
	eq([B.levelOf(44), B.levelOf(45), B.levelOf(89), B.levelOf(90)], [1, 2, 2, 3]);
	const v = B.bankView(r, 0, 0).me;
	eq([v.xp, v.level, v.next], [15, 1, 45]);
	const burg = B.crime(r, 0, 'barburg', null, 0);
	eq([burg.ok, burg.amount, burg.card], [true, 100, 'peek'], 'cash and a card');
});

test('caught: the fine comes from the bank, then dirty chips, then it is more jail and the chest gets it', () => {
	const r = room([0], [999, 0]); // caught; jail 30 s
	r.seats[0].banked = 60;
	r.seats[0].stack = r.seats[0].dirty = 30;
	const c = B.crime(r, 0, 'shoplift', null, 0);
	eq([c.ok, c.fine, c.short, c.ms], [false, 150, 60, 36000], '60 short: 6 s more');
	eq([B.banked(r.seats[0]), r.seats[0].stack, r.seats[0].dirty], [0, 0, 0]);
	eq(r.seats[0].debts || [], [], 'no debt to the court');
	eq(r.bank.chest, 90, 'what was paid goes into the community chest');
	ok(B.jailed(r.seats[0], 35999));
	ok(!B.jailed(r.seats[0], 36000));
	eq(B.shortMs(r, 100000), 60000, 'at most a minute more');
	eq(B.crimeBlock(r, 0, 0), "You're in jail.");
});

test('takes and fines stay the same whatever the stakes', () => {
	const r = room([0], [0, 0]);
	R.table(r, 'dice').g.mult = 10;
	r.mult = 10;
	eq(B.crime(r, 0, 'shoplift', null, 0).amount, 20);
	eq(B.bankView(r, 0).crimeMenu.bankburg.fine, 800);
	eq(B.bankView(r, 0).crimeMenu.bankburg.take, [150, 300]);
});

test('pickpocket: 10% of their cash, or pay them twice that', () => {
	const r = room([0, 1000, 0], [0, 999, 0]);
	eq(B.pickable(r, 0, 0), [1], 'only someone with money in hand');
	const got = B.crime(r, 0, 'pick', 1, 0);
	eq([got.ok, got.amount, got.victim], [true, 100, 'P1']);
	eq([r.seats[0].stack, B.dirty(r.seats[0]), r.seats[1].stack], [100, 100, 900]);
	ok(R.viewFor(r, 1).news.some((n) => n.kind === 'picked' && n.amount === 100), 'the victim notices');
	ok(!R.viewFor(r, 2).news.length, 'nobody else does');
	r.seats[2].banked = 500;
	const caught = B.crime(r, 2, 'pick', 1, 0);
	eq([caught.ok, caught.fine], [false, 180], 'twice the 90 they went for');
	eq([B.banked(r.seats[2]), r.seats[1].stack, B.cash(r.seats[1])], [320, 1080, 1080], 'paid to the victim, clean');
	ok(R.viewFor(r, 1).news.some((n) => n.kind === 'pickCaught' && n.seat === 2));
});

test('pickpocket reaches players in a hand: their chips behind, never the pot or the last chip', () => {
	const r = room([0, 1000, 1000], [0, 0]);
	R.sit(r, 1, 'stud');
	R.sit(r, 2, 'stud');
	R.deal(r, 'stud');
	const g = R.table(r, 'stud').g;
	ok(P.handLive(g));
	eq(B.pickable(r, 0, 0), [1, 2], 'seated players in a hand are within reach');
	const before = r.seats[1].stack;
	const inPot = R.putIn(r, 1); // the ante, and the bring-in if seat 1 posted it
	const got = B.crime(r, 0, 'pick', 1, 0);
	eq([got.ok, got.amount], [true, Math.floor(before / 10)]);
	eq(R.putIn(r, 1), inPot, 'the pot stays as it was');
	r.seats[2].stack = 1; // one chip behind: nothing to take
	r.seats[0].lastMark = null; // (seat 1 was just picked: off limits for one go)
	eq(B.pickable(r, 0, 0), [1]);
});

test('rob: half their cash in hand, never the bank', () => {
	const r = room([0, 1000], [0]);
	r.seats[1].banked = 5000;
	throws(() => B.crime(r, 0, 'rob', 1, 0), 'Henchman first');
	r.seats[0].xp = 45;
	const got = B.crime(r, 0, 'rob', 1, 0);
	eq(got.amount, 500);
	eq([r.seats[1].stack, B.banked(r.seats[1]), B.dirty(r.seats[0])], [500, 5000, 500]);
	ok(R.viewFor(r, 1).news.some((n) => n.kind === 'robbed' && n.seat === 0));
});

test('levels make old crimes easier: +5% a level, pickpocket +10% up to 75%', () => {
	const C = B.CRIMES;
	eq([0, 1, 2, 3].map((l) => Math.round(B.oddsAt(C.pick, l) * 100)), [50, 60, 70, 75]);
	eq([0, 1, 2, 3].map((l) => Math.round(B.oddsAt(C.shoplift, l) * 100)), [75, 80, 85, 90]);
	eq([2, 3].map((l) => Math.round(B.oddsAt(C.rob, l) * 100)), [25, 30]);
	const r = room([0, 1000], [0]);
	r.seats[0].xp = 90;
	const m = B.bankView(r, 0, 0).crimeMenu;
	eq([m.pick.odds, Math.round(m.pick.bonus * 100), Math.round(m.rob.bonus * 100)], [0.75, 25, 5]);
	r.seats[0].xp = 15;
	r.rand = () => 690; // 69%: a Crook (50%) fails, a Goon pickpocket (60%) fails, 70% would not
	ok(!B.crime(r, 0, 'pick', 1, 0).ok);
});

test('never the same mark twice in a row', () => {
	const r = room([0, 1000, 1000], [0, 0, 0]);
	r.seats[0].xp = 45;
	B.crime(r, 0, 'pick', 1, 0);
	eq(B.pickable(r, 0, 0), [2], 'the last mark is off the list');
	eq(B.bankView(r, 0, 0).me.lastMark, 1);
	throws(() => B.crime(r, 0, 'rob', 1, 0), 'not them again, robbing either');
	B.crime(r, 0, 'rob', 2, 0);
	eq(B.pickable(r, 0, 0), [1], 'someone else in between: fair game again');
});

// A dice round between seats 0 (shooter) and 1, both betting `n`; the shooter rolls craps.
function craps(r, n) {
	const g = R.table(r, 'dice').g;
	g.shooter = 0;
	g.rand = () => 0;
	R.sit(r, 0, 'dice');
	R.sit(r, 1, 'dice');
	R.deal(r, 'dice');
	R.request(r, 0, { t: 'game', table: 'dice', move: 'stake', amount: n });
	R.request(r, 1, { t: 'game', table: 'dice', move: 'fade', amount: n });
	R.request(r, 0, { t: 'game', table: 'dice', move: 'roll' });
	R.tidy(r);
}

test('dirty chips are bet first, and a won pot is all clean', () => {
	const r = room([300, 300]);
	r.seats[0].dirty = 200;
	r.seats[1].dirty = 100;
	craps(r, 150);
	eq([r.seats[0].stack, r.seats[0].dirty], [150, 50], 'the loss spent dirty chips');
	eq([r.seats[1].stack, r.seats[1].dirty], [450, 0], 'the win washed the dirty bet');
	ok(R.viewFor(r, 1).news.some((n) => n.kind === 'washed' && n.amount === 100));
	eq(R.score(r, 1), 450, 'all of it counts now');
});

test('an all-in nobody calls washes only the part that was matched', () => {
	const r = room([500, 500]);
	r.seats[0].dirty = 500;
	R.sit(r, 0, 'stud');
	R.sit(r, 1, 'stud');
	R.deal(r, 'stud');
	const g = R.table(r, 'stud').g;
	let allIn = false;
	let guard = 0;
	while (g.hand.phase !== 'done' && guard++ < 50) {
		const i = g.hand.toAct;
		const L = R.viewFor(r, i).legal;
		if (i === 0 && L.raise) {
			R.request(r, 0, { t: 'game', table: 'stud', move: 'raise', amount: L.raise.max });
			allIn = true;
		} else if (i === 0) R.request(r, 0, { t: 'game', table: 'stud', move: L.check ? 'check' : 'call' });
		else R.request(r, 1, { t: 'game', table: 'stud', move: allIn ? 'fold' : L.check ? 'check' : 'call' });
	}
	ok(allIn && R.putIn(r, 0) === 500, 'seat 0 went all in');
	const won = R.calledIn(r, 0);
	ok(won > 0 && won < 500, 'seat 1 matched a part of it');
	R.tidy(r);
	eq(r.seats[0].stack, 500 + won);
	eq(r.seats[0].dirty, 500 - won, 'only what seat 1 matched came out clean');
});

test('dirty money only bets: no flips, cards, bounties, lending or deposits', () => {
	const r = room([300, 1000, 0]);
	r.seats[0].dirty = 300;
	throws(() => R.request(r, 0, { t: 'challenge', to: 1, stake: 10 }), 'no flips');
	throws(() => R.request(r, 0, { t: 'buy', card: 'peek' }), 'no cards');
	throws(() => R.request(r, 0, { t: 'bounty', on: 1, amount: 100 }), 'no bounties');
	throws(() => R.request(r, 0, { t: 'deposit', amount: 100 }), 'no deposits');
	B.askTable(r, 2, 100);
	throws(() => B.makeOffer(r, 0, 2, { amount: 100, rate: 0.1 }), 'no lending');
});

test('rob the pot: it vanishes at the showdown, or the robber pays it to the players', () => {
	const r = room([0, 1000, 1000, 0], []);
	r.seats[0].xp = 45;
	r.rand = () => 0; // the job works
	R.table(r, 'dice').g.shooter = 1;
	R.table(r, 'dice').g.rand = () => 0; // craps
	R.sit(r, 1, 'dice');
	R.sit(r, 2, 'dice');
	R.deal(r, 'dice');
	eq(B.robbable(r, 0), ['dice']);
	eq(B.crime(r, 0, 'robpot', 'dice', 0), { kind: 'robpot', pending: true, table: 'Street Dice' });
	ok(B.crimeBlock(r, 0, 0), 'one job at a time');
	R.request(r, 1, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	R.request(r, 2, { t: 'game', table: 'dice', move: 'fade', amount: 100 });
	R.request(r, 1, { t: 'game', table: 'dice', move: 'roll' }, 0);
	eq([r.seats[1].stack, r.seats[2].stack, r.seats[0].stack, B.dirty(r.seats[0])], [900, 900, 200, 200], 'both lose their bets');
	ok(R.viewFor(r, 3).news.some((n) => n.kind === 'potRobbed' && n.amount === 200));
	eq(B.xpOf(r.seats[0]), 55);
	// Caught: a fine as big as the pot, to each player what they put in.
	r.seats[3].xp = 45;
	r.seats[3].banked = 150;
	r.rand = (n) => (n === 1000 ? 999 : 0);
	R.table(r, 'dice').g.shooter = 1;
	R.deal(r, 'dice');
	B.crime(r, 3, 'robpot', 'dice', 0);
	R.request(r, 1, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	R.request(r, 2, { t: 'game', table: 'dice', move: 'fade', amount: 100 });
	R.request(r, 1, { t: 'game', table: 'dice', move: 'roll' }, 0);
	// The hand paid as usual (P1 800, P2 1000), then the fine: 100 to P1, 50 to P2 and 50 short.
	eq([r.seats[1].stack, r.seats[2].stack, B.banked(r.seats[3])], [900, 1050, 0]);
	eq(r.seats[3].debts || [], [], 'what he could not pay is jail time, not a debt');
	ok(B.jailed(r.seats[3], 1));
});

test('heat: every cheat is easier to spot, and clean hands cool it', () => {
	const s = {};
	eq(Bar.heatOf(s), 0);
	for (const k of [1, 2, 3, 3]) {
		s.heat = Math.min(3, Bar.heatOf(s) + 1);
		eq(s.heat, k);
	}
	eq(Bar.CATCH, [1 / 5, 1 / 3, 1 / 2, 2 / 3]);
	s.heat = 2;
	for (let k = 0; k < 9; k++) Bar.cool(s);
	eq(s.heat, 2);
	Bar.cool(s);
	eq(s.heat, 1, 'ten clean hands');
	s.cheated = true;
	Bar.cool(s);
	eq([s.heat, s.cheated], [1, undefined], 'a hand with a cheat is not clean');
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
