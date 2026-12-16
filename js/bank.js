// Back to the Table, the vault and crime: what a player can do with money outside the games.
// No DOM, no network.
//
// - The bank doesn't lend to players (it did until 12-14; bankLoan and bankGamble stay for the
//   tests of how a loan runs, but no request reaches them).
// - Friend loan: ask the table; anyone can offer an amount and a rate (or a gamble).
// - A gamble: get your cash up to a part of the loan before you've lost that part, and that's
//   all you pay back. Miss it and you owe one and a half times the loan.
// - Nobody lends to a player who owes more than LIMIT× the start stack.
// - A broke player's ask stays up until every other person in the room has offered or said No.
// - The vault: deposit clean cash at the Bank window and take it out again, on the floor. Banked
//   money can't be bet, robbed or shot; it counts in the standings.
// - Crime (CRIMES): for anyone with empty pockets (no clean or borrowed chips in hand; dirty
//   chips are fine). It pays dirty chips. Crimes that work earn XP, and XP climbs the LEVELS:
//   Crook, Goon, Henchman, Don. Caught, you pay a fine and go to jail. A fine comes out of the
//   bank first, then dirty chips in hand, and what's left becomes a debt. Some fines go to the
//   victim; the rest leave the game. Takes and fines grow with the stakes, like bar prices.
//
// Money comes in four kinds. Banked money sits in the vault. In your stack, loaned chips are the
// borrowed part, dirty chips came from crime, and cash is the rest. Bets come out of dirty chips
// first, then loaned ones (you see them go while the hand runs). Whatever you take out of a pot
// is clean: a won pot washes your own dirty bet too. Dirty chips can only be bet: no bar cards
// (but the gun), no deposits, no paying loans, no lending, no bounties, no coin flips. They
// count for nothing in the standings until they're washed.
// When the loaned part is gone the loan is due: it's paid from cash, and what cash can't cover
// becomes a debt. Each debt takes a cut of everything you win until it's paid off.
//
// Wins and losses are counted per hand (or dice round): `markRound` notes every stack when a
// hand starts and `settleRound` compares when it's over. Getting your own bet back is not a win.
import { inPlay, putIn, calledIn, busy as seatBusy, inLiveHand, table, tableOf } from './room.js';
import { randInt } from './poker.js';
import * as Bar from './bar.js';

export const SETTINGS = {
	bankRate: 0.5, // a bank loan costs 50%
	bankShare: 0.5, // the bank lends up to half the cash in circulation
	garnish: 0.05, // each debt takes 5% of what you win (the host can change it)
	garnishCap: 0.5, // all debts together take at most half
	penalty: 1.5, // a missed gamble: you owe 1.5× what you borrowed
	limit: 3, // no new loans while you owe more than 3× the start stack
	jailMinMs: 60000, // a cheat caught at the bar's cards: 1 to 5 minutes
	jailMaxMs: 300000,
	maxRate: 5, // friends can charge up to 500%
	shortChips: 10, // a fine you can't pay: a second more in jail for every this many chips short
	shortMaxMs: 60000, // up to a minute more
};

// The ladder: XP you need for each level. You keep the crimes below.
export const LEVELS = [
	['Crook', 0],
	['Goon', 15],
	['Henchman', 45],
	['Don', 90],
];

// Every crime at ×1 stakes. take and fine are in chips (× the stakes step); jail in seconds.
// Tuned with test/sim.js (two crooks crime-maxxing among bots): the takes that make new money
// (shoplift, the burglaries) are a quarter to half of the design page's, so money in play stays
// near 1.5× the start. Every crime but shoplifting loses money on average if the fine is paid:
// what it pays is XP, and a way back when you're broke.
// share: the part of the victim's cash in hand you go for (min: at least this, × the stakes).
// fineX: the fine is this many times what you went for, paid to the victim.
// robpot's fine is the pot, paid to everyone who had chips in it.
// odds are at the crime's own level: every level you climb past it adds climb (CLIMB unless the
// crime says), up to max if it has one. A pickpocket goes 50% → 60% → 70% → 75% as a Don.
export const CRIMES = {
	shoplift: { title: 'Shoplift', level: 0, odds: 0.75, take: [20, 60], fine: 150, jail: [30, 60], xp: 1 },
	pick: { title: 'Pickpocket', level: 0, odds: 0.5, climb: 0.1, max: 0.75, share: 0.1, min: 50, fineX: 2, jail: [60, 120], xp: 2, target: 'player' },
	barburg: { title: 'Bar burglary', level: 1, odds: 0.3, take: [100, 200], card: true, fine: 500, jail: [120, 240], xp: 5 },
	bankburg: { title: 'Bank burglary', level: 1, odds: 0.3, take: [150, 300], fine: 800, jail: [120, 240], xp: 6 },
	robpot: { title: 'Rob the pot', level: 2, odds: 0.3, jail: [180, 300], xp: 10, target: 'table' },
	rob: { title: 'Rob', level: 2, odds: 0.25, share: 0.5, min: 0, fineX: 1, jail: [240, 300], xp: 10, target: 'player' },
};
export const CLIMB = 0.05;
// The odds of crime C for someone at `level`.
export const oddsAt = (C, level) => Math.min(C.max ?? 1, C.odds + (C.climb ?? CLIMB) * Math.max(0, level - C.level));
// The gun: sold under the bar's counter to a Don, for dirty money only. One shot ends the night.
// Its price doesn't grow with the stakes.
export const GUN = { level: 3, price: 2000 };
export const FOREVER_MS = 1e9; // the shooter's sentence: the rest of the night and then some

// The gamble's three windows: pay back this share before you've lost this share.
export const TIERS = [0.25, 0.5, 0.75];

export function initBank(room, opts = {}) {
	const o = opts.bank || {};
	const crimes = Object.fromEntries(Object.entries(CRIMES).map(([k, c]) => [k, { ...c, ...((o.crimes || {})[k] || {}) }]));
	room.bank = { settings: { ...SETTINGS, ...o, crimes }, requests: {}, offers: [], nextId: 1, crimes: [], potJobs: [], chest: 0 };
	room.rand = opts.rand ?? randInt;
}

function say(room, text) {
	room.log.push(text);
	if (room.log.length > 60) room.log.splice(0, room.log.length - 60);
}

const debtsOf = (s) => s.debts || (s.debts = []);
// What a seat has put into the hand going on so far (its stack is lower than when it started).
const spent = (s) => (s.mark != null ? Math.max(0, s.mark - s.stack) : 0);
// Dirty chips left right now: bets are spent from them first.
export const dirty = (s) => (s ? Math.max(0, (s.dirty || 0) - spent(s)) : 0);
// Loaned chips left right now: spent after the dirty ones.
export const loaned = (s) => {
	if (!s || !s.loan) return 0;
	return Math.max(0, s.loan.left - Math.max(0, spent(s) - (s.dirty || 0)));
};
// Clean cash in hand: what you can spend, lend, bank or flip for.
export const cash = (s) => (s ? s.stack - loaned(s) - dirty(s) : 0);
export const banked = (s) => (s ? s.banked || 0 : 0);
// What a robber can reach: everything in hand that isn't borrowed.
const inHand = (s) => (s ? s.stack - loaned(s) : 0);
// Fines that go to nobody are owed to 'law'; like 'bank', the money leaves the game.
const AWAY = new Set(['bank', 'law']);
const seatByName = (room, name) => (AWAY.has(name) ? -1 : room.seats.findIndex((s) => s && s.name === name));
const lenderName = (to) => (to === 'bank' ? 'the bank' : to === 'law' ? 'the court' : to);
const busy = (room, i) => seatBusy(room, i);
export const jailed = (s, now) => !!s && (s.jailUntil || 0) > now;

// Moves chips in or out of a stack outside the game, so they don't count as a win or a loss.
function move(room, i, n) {
	const s = room.seats[i];
	s.stack += n;
	if (s.mark != null) s.mark += n;
}

// Clean cash from outside the game (the community chest).
export const payOut = (room, i, n) => move(room, i, n);

// Takes everything a seat has in 'hand' (all its chips) or in the 'bank' into the community chest.
export function seize(room, i, what) {
	const s = room.seats[i];
	let n;
	if (what === 'bank') {
		n = banked(s);
		s.banked = 0;
	} else {
		n = s.stack;
		move(room, i, -n);
		s.dirty = 0;
		if (s.loan) s.loan.left = 0;
	}
	room.bank.chest = (room.bank.chest || 0) + n;
	return n;
}

// Chips everyone has that are their own: stacks and what's in play, without loaned chips.
export function circulation(room) {
	return room.seats.reduce((t, s, i) => t + (s ? s.stack + banked(s) + inPlay(room, i) - (s.loan ? s.loan.left : 0) : 0), 0);
}

export const bankMax = (room) => Math.floor(circulation(room) * room.bank.settings.bankShare);

// What a seat owes (its loan and its debts), and what others owe it.
export function owes(room, i) {
	const s = room.seats[i];
	if (!s) return 0;
	return (s.loan ? s.loan.owed : 0) + debtsOf(s).reduce((t, d) => t + d.amount, 0);
}
export function owedTo(room, i) {
	const me = room.seats[i];
	if (!me) return 0;
	let t = 0;
	for (const s of room.seats) {
		if (!s || s === me) continue;
		if (s.loan && s.loan.from === me.name) t += s.loan.owed;
		for (const d of debtsOf(s)) if (d.to === me.name) t += d.amount;
	}
	return t;
}

// Can seat i use the broke menu right now?
// Owes too much to borrow: the bank and friends say no.
export const overLimit = (room, i) => owes(room, i) > room.bank.settings.limit * room.startStack;
function needCredit(room, i) {
	if (overLimit(room, i)) throw new Error(`You owe more than ${room.bank.settings.limit * room.startStack}. Nobody will lend to you: pay something off, or try crime.`);
}

export function broke(room, i, now = Date.now()) {
	const s = room.seats[i];
	return !!s && s.stack === 0 && !s.loan && !banked(s) && !s.dead && !busy(room, i) && !jailed(s, now);
}

function needBroke(room, i, now) {
	const s = room.seats[i];
	if (!s) throw new Error('No such seat.');
	if (s.dead) throw new Error("You're dead.");
	if (jailed(s, now)) throw new Error("You're in jail.");
	if (s.stack > 0) throw new Error('You still have chips.');
	if (banked(s)) throw new Error(`You have ${banked(s)} in the bank: take it out first.`);
	if (s.loan) throw new Error('You already have a loan.');
	if (busy(room, i)) throw new Error('Wait until this hand is over.');
	return s;
}

const wholeChips = (x, max) => {
	const n = Math.floor(Number(x));
	if (!Number.isFinite(n) || n < 1) throw new Error('Pick an amount.');
	if (n > max) throw new Error(`You can get at most ${max}.`);
	return n;
};

function startLoan(room, i, from, amount, terms) {
	const s = room.seats[i];
	s.loan = { from, amount, left: amount, spent: 0, ...terms };
	move(room, i, amount);
	clearRequest(room, i);
}

export function bankLoan(room, i, amount, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const n = wholeChips(amount, bankMax(room));
	const owed = Math.ceil(n * (1 + room.bank.settings.bankRate));
	startLoan(room, i, 'bank', n, { kind: 'loan', owed });
	say(room, `${room.seats[i].name} borrows ${n} from the bank and owes ${owed}.`);
}

function gambleTerms(n, tier) {
	const share = TIERS[tier];
	if (share == null) throw new Error('Pick a window.');
	return { kind: 'gamble', tier, owed: Math.ceil(n * share), window: Math.ceil(n * share) };
}

export function bankGamble(room, i, amount, tier, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const n = wholeChips(amount, bankMax(room));
	const t = gambleTerms(n, Number(tier));
	startLoan(room, i, 'bank', n, t);
	say(room, `${room.seats[i].name} makes a gamble with the bank: ${n} now, pay back only ${t.owed} before losing ${t.window}.`);
}

// ---------- friends ----------

export function askTable(room, i, amount, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const n = wholeChips(amount, 1e9);
	room.bank.requests[i] = { amount: n, no: [] };
	say(room, `${room.seats[i].name} asks the table for ${n}.`);
}

export function clearRequest(room, i) {
	delete room.bank.requests[i];
	room.bank.offers = room.bank.offers.filter((o) => o.to !== i);
}

// Seat `from` says No to seat `to`'s ask (and takes back any offer it made).
export function declineAsk(room, from, to) {
	const r = room.bank.requests[to];
	if (!r || !room.seats[to]) throw new Error("They're not asking any more.");
	if (!r.no.includes(from)) r.no.push(from);
	room.bank.offers = room.bank.offers.filter((o) => !(o.from === from && o.to === to));
	say(room, `${room.seats[from].name} won't lend to ${room.seats[to].name}.`);
}

// Someone left the room: their offers go, and nobody waits for their answer.
export function forgetSeat(room, i) {
	room.bank.offers = room.bank.offers.filter((o) => o.from !== i);
	for (const r of Object.values(room.bank.requests)) r.no = r.no.filter((j) => j !== i);
}

// A friend's offer: { amount, rate } for a loan, or { amount, gamble: tier }.
export function makeOffer(room, from, to, terms) {
	const s = room.seats[from];
	if (!s) throw new Error('No such seat.');
	if (!room.bank.requests[to] || !room.seats[to]) throw new Error("They're not asking any more.");
	if (from === to) throw new Error("You can't lend to yourself.");
	const max = cash(s) - 1;
	if (max < 1) throw new Error('You need cash of your own to lend.');
	const amount = wholeChips(terms.amount, max);
	const offer = { id: room.bank.nextId++, from, to, amount };
	if (terms.gamble != null) Object.assign(offer, { gamble: Number(terms.gamble) }, gambleTerms(amount, Number(terms.gamble)));
	else {
		const rate = Math.round(Number(terms.rate) * 100) / 100;
		if (!Number.isFinite(rate) || rate < 0 || rate > room.bank.settings.maxRate) throw new Error(`Pick a rate from 0 to ${room.bank.settings.maxRate * 100}%.`);
		Object.assign(offer, { kind: 'loan', rate, owed: Math.ceil(amount * (1 + rate)) });
	}
	room.bank.offers = room.bank.offers.filter((o) => !(o.from === from && o.to === to));
	room.bank.offers.push(offer);
	say(room, `${s.name} offers ${room.seats[to].name} ${amount}${offer.kind === 'gamble' ? ` as a gamble (pay back ${offer.owed})` : ` at ${Math.round(offer.rate * 100)}%`}.`);
	return offer.id;
}

export function withdrawOffer(room, from, id) {
	room.bank.offers = room.bank.offers.filter((o) => !(o.id === id && o.from === from));
}

export function acceptOffer(room, i, id, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const o = room.bank.offers.find((x) => x.id === id && x.to === i);
	if (!o) throw new Error('That offer is gone.');
	const lender = room.seats[o.from];
	if (!lender) throw new Error('That offer is gone.');
	if (busy(room, o.from)) throw new Error(`${lender.name} is in a hand. Try again when it's over.`);
	if (cash(lender) - 1 < o.amount) throw new Error(`${lender.name} doesn't have that much any more.`);
	move(room, o.from, -o.amount);
	const { kind, owed, tier, window } = o;
	startLoan(room, i, lender.name, o.amount, kind === 'gamble' ? { kind, owed, tier, window } : { kind, owed });
	room.bank.offers = room.bank.offers.filter((x) => x.from !== o.from || cash(lender) - 1 >= x.amount);
	say(room, `${room.seats[i].name} takes ${lender.name}'s ${o.amount} and owes ${owed}.`);
}

// ---------- paying back ----------

// Pays `to` (a name, or 'bank') from seat i's cash. The bank's share just leaves the game.
function payTo(room, i, to, n) {
	if (n <= 0) return;
	move(room, i, -n);
	const j = seatByName(room, to);
	if (j >= 0) move(room, j, n);
}

// A loan or debt paid in full: news for the lender only (a person, not the bank or the court).
function notePaidOff(room, i, to, what) {
	const j = seatByName(room, to);
	if (j >= 0) noteNews(room, { kind: 'paid', seat: i, what, only: [j] });
}

export function payEarly(room, i) {
	const s = room.seats[i];
	if (!s || !s.loan) throw new Error('You have no loan.');
	if (busy(room, i)) throw new Error('Wait until this hand is over.');
	const L = s.loan;
	const n = Math.min(cash(s), L.owed);
	if (n <= 0) throw new Error('You have no cash to pay with. Loaned chips can only be lost.');
	payTo(room, i, L.from, n);
	L.owed -= n;
	if (L.owed === 0) {
		s.loan = null; // what's left of the loaned chips is yours now
		say(room, `${s.name} pays off ${lenderName(L.from)}.`);
		notePaidOff(room, i, L.from, 'loan');
	} else say(room, `${s.name} pays ${n} toward the loan from ${lenderName(L.from)}; ${L.owed} still owed.`);
}

// ---------- the vault ----------

// Clean cash only, on the floor (room.js checks), never in the middle of a hand.
// `forced`: the night ends with a shot and the dead player's cash goes in, whatever it is.
export function deposit(room, i, amount, forced = false) {
	const s = room.seats[i];
	if (!s) throw new Error('No such seat.');
	if (forced) {
		const n = cash(s);
		move(room, i, -n);
		s.banked = banked(s) + n;
		return;
	}
	if (busy(room, i)) throw new Error('Wait until this hand is over.');
	const have = cash(s);
	if (have < 1) throw new Error(dirty(s) ? 'The bank only takes clean cash. Wash the dirty chips at a table first.' : 'You have no cash to bank.');
	const n = amount === 'all' ? have : wholeChips(amount, have);
	move(room, i, -n);
	s.banked = banked(s) + n;
	say(room, `${s.name} banks ${n}.`);
}

export function withdraw(room, i, amount) {
	const s = room.seats[i];
	if (!s) throw new Error('No such seat.');
	if (s.dead) throw new Error("You're dead.");
	if (busy(room, i)) throw new Error('Wait until this hand is over.');
	if (!banked(s)) throw new Error('You have nothing in the bank.');
	const n = amount === 'all' ? banked(s) : wholeChips(amount, banked(s));
	s.banked -= n;
	move(room, i, n);
	say(room, `${s.name} takes ${n} out of the bank.`);
}

// ---------- crime ----------

const roll = (room, lo, hi, step = 1) => lo + room.rand(Math.floor((hi - lo) / step) + 1) * step;

// A cheat's jail sentence at the bar's cards, in ms, between the settings' min and max.
export function sentence(room) {
	const st = room.bank.settings;
	return roll(room, st.jailMinMs / 1000, st.jailMaxMs / 1000) * 1000;
}

export const xpOf = (s) => (s && s.xp) || 0;
// The level index for an XP count: 0 Crook … 3 Don.
export const levelOf = (xp) => LEVELS.reduce((l, [, need], k) => (xp >= need ? k : l), 0);
export const crimeSpec = (room, kind) => room.bank.settings.crimes[kind];
// Crime doesn't grow with the stakes: takes, fines and the gun's price stay the same all night
// (a pickpocket, a robber and a pot robber still go after what their victim has).
export const gunPrice = () => GUN.price;

// Why seat i can't do crime right now, or ''.
export function crimeBlock(room, i, now = Date.now()) {
	const s = room.seats[i];
	if (!s) return 'No such seat.';
	if (room.ended) return 'The night is over.';
	if (s.dead) return "You're dead.";
	if (jailed(s, now)) return "You're in jail.";
	if (busy(room, i)) return 'Wait until this hand is over.';
	if (room.bank.potJobs.some((j) => j.seat === i)) return "You're waiting to snatch a pot.";
	if (loaned(s) > 0) return 'Not with borrowed chips in your pockets.';
	if (cash(s) > 0) return 'Crime needs empty pockets: bank your cash first.';
	return '';
}
function needCrime(room, i, now) {
	const why = crimeBlock(room, i, now);
	if (why) throw new Error(why);
	return room.seats[i];
}

// What a thief can take from seat j: what's in hand, but never someone's last chip while they're
// in a hand (the chips in the pot are out of reach anyway).
const reach = (room, j) => Math.max(0, inHand(room.seats[j]) - (busy(room, j) ? 1 : 0));
// Who seat i could pick or rob: anyone else with something within reach, at a table or not,
// but not in jail, and not the one you went after last time (never the same mark twice in a row).
export function pickable(room, i, now = Date.now()) {
	const last = room.seats[i] && room.seats[i].lastMark;
	return room.seats.map((o, j) => (o && j !== i && j !== last && !o.dead && !jailed(o, now) && reach(room, j) > 0 ? j : -1)).filter((j) => j >= 0);
}
// Tables with a hand going, whose pot seat i could snatch at the showdown.
export function robbable(room, i) {
	const mine = tableOf(room, i);
	return room.tables.filter((t) => t !== mine && t.G.live(t.g) && !room.bank.potJobs.some((j) => j.table === t.id)).map((t) => t.id);
}

// Dirty chips land in seat i's stack.
function gainDirty(room, i, n) {
	move(room, i, n);
	room.seats[i].dirty = (room.seats[i].dirty || 0) + n;
}

// Takes n from what victim j has in hand; dirty chips go in proportion.
function steal(room, j, n) {
	const o = room.seats[j];
	const d = Math.min(dirty(o), Math.round((n * dirty(o)) / (inHand(o) || 1)));
	o.dirty = (o.dirty || 0) - d;
	move(room, j, -n);
}

// A fine: out of the bank first, then dirty chips in hand. What you can't pay is `short`: it isn't
// a debt, it's more time in jail (shortMs). `to` is a victim's name (they get it as clean cash) or
// 'law' (it goes into the community chest).
export function fine(room, i, amount, to = 'law') {
	const s = room.seats[i];
	let left = amount;
	const fromBank = Math.min(banked(s), left);
	s.banked = banked(s) - fromBank;
	left -= fromBank;
	const fromDirty = Math.min(dirty(s), left);
	s.dirty = (s.dirty || 0) - fromDirty;
	move(room, i, -fromDirty);
	left -= fromDirty;
	const j = seatByName(room, to);
	if (j >= 0) move(room, j, amount - left);
	else if (to === 'law') room.bank.chest = (room.bank.chest || 0) + amount - left;
	return { paid: amount - left, short: left };
}

// The extra jail time for a fine `short` chips short.
export function shortMs(room, short) {
	const st = room.bank.settings;
	return short > 0 ? Math.min(st.shortMaxMs, Math.ceil(short / st.shortChips) * 1000) : 0;
}

function jail(room, i, C, now, short = 0) {
	const ms = roll(room, C.jail[0], C.jail[1]) * 1000 + shortMs(room, short);
	room.seats[i].jailUntil = now + ms;
	return ms;
}

function earn(room, i, xp) {
	const s = room.seats[i];
	const was = levelOf(xpOf(s));
	s.xp = xpOf(s) + xp;
	const now = levelOf(s.xp);
	return now > was ? LEVELS[now][0] : null;
}

// A jail sentence in words: "45 seconds", "2 minutes", "1 minute and 30 seconds".
export function duration(ms) {
	const t = Math.round(ms / 1000);
	const m = Math.floor(t / 60);
	const s = t % 60;
	const unit = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
	if (!m) return unit(s, 'second');
	return s ? `${unit(m, 'minute')} and ${unit(s, 'second')}` : unit(m, 'minute');
}

// Commit a crime. `target` is a seat for pick and rob, a table id for robpot.
export function crime(room, i, kind, target, now = Date.now()) {
	const C = crimeSpec(room, kind);
	if (!C) throw new Error('No such crime.');
	const s = needCrime(room, i, now);
	if (levelOf(xpOf(s)) < C.level) throw new Error(`${C.title} opens up at ${LEVELS[C.level][0]} (${LEVELS[C.level][1]} XP).`);
	clearRequest(room, i);
	if (C.target === 'table') return robPot(room, i, String(target), C, now);
	let victim = -1;
	let want = 0;
	if (C.target === 'player') {
		victim = Number(target);
		if (victim === s.lastMark && room.seats[victim]) throw new Error(`You just went after ${room.seats[victim].name}: pick someone else this time.`);
		if (!pickable(room, i, now).includes(victim)) throw new Error("You can't get near them right now.");
		const o = room.seats[victim];
		want = Math.min(reach(room, victim), Math.max(C.min, Math.floor(inHand(o) * C.share)));
	}
	s.jobs = (s.jobs || 0) + 1;
	if (victim >= 0) s.lastMark = victim;
	const o = room.seats[victim];
	if (room.rand(1000) < oddsAt(C, levelOf(xpOf(s))) * 1000) {
		let amount = want;
		let card = null;
		if (victim >= 0) steal(room, victim, want);
		else amount = roll(room, C.take[0], C.take[1], 10);
		gainDirty(room, i, amount);
		if (C.card && Bar.carried(s) < Bar.CARRY) {
			const kinds = Object.keys(Bar.CARDS);
			card = kinds[room.rand(kinds.length)];
			Bar.cardsOf(s)[card]++;
		}
		const up = earn(room, i, C.xp);
		if (kind === 'pick') {
			say(room, `Someone picks ${o.name}'s pocket: ${amount} gone.`);
			noteNews(room, { kind: 'picked', amount, only: [victim] });
		} else if (kind === 'rob') {
			say(room, `${s.name} holds up ${o.name} and takes ${amount}.`);
			noteNews(room, { kind: 'robbed', seat: i, on: victim, amount });
		} else say(room, `${s.name} pulls off a ${C.title.toLowerCase()} and comes away with ${amount} in dirty money.`);
		return noteCrime(room, i, { kind, ok: true, amount, card, xp: C.xp, levelUp: up, victim: o ? o.name : undefined });
	}
	const amount = victim >= 0 ? C.fineX * want : C.fine;
	const paid = fine(room, i, amount, victim >= 0 ? o.name : 'law');
	const ms = jail(room, i, C, now, paid.short);
	if (victim >= 0) {
		say(room, `${o.name} catches ${s.name} ${kind === 'pick' ? 'with a hand in their pocket' : 'trying to rob them'}. ${s.name} pays them ${amount} and goes to jail for ${duration(ms)}.`);
		noteNews(room, { kind: kind === 'pick' ? 'pickCaught' : 'robCaught', seat: i, on: victim, amount, only: kind === 'pick' ? [victim] : undefined });
	} else say(room, `${s.name} is caught trying a ${C.title.toLowerCase()}: a ${amount} fine and ${duration(ms)} in jail.`);
	return noteCrime(room, i, { kind, ok: false, ms, fine: amount, short: paid.short, victim: o ? o.name : undefined });
}

// Rob the pot: you wait by the table and snatch the pot at the showdown, before the winner
// collects. Whether it works is rolled now; it plays out when the hand is over (settleRound).
function robPot(room, i, id, C, now) {
	const t = table(room, id);
	if (!t || !robbable(room, i).includes(id)) throw new Error('There is no hand going there to rob.');
	const s = room.seats[i];
	s.jobs = (s.jobs || 0) + 1;
	const job = { seat: i, table: id, hand: t.dealt, ok: room.rand(1000) < oddsAt(C, levelOf(xpOf(s))) * 1000, at: now };
	room.bank.potJobs.push(job);
	say(room, `${s.name} hangs around ${t.title}.`);
	return { kind: 'robpot', pending: true, table: t.title };
}

// Called by settleRound for a table whose hand is over: the pot vanishes, or the robber pays.
function snatch(room, job, hand, now) {
	const C = crimeSpec(room, 'robpot');
	const t = table(room, job.table);
	const s = room.seats[job.seat];
	const put = hand.map((k) => [k, putIn(room, k)]).filter(([, n]) => n > 0);
	const pot = put.reduce((a, [, n]) => a + n, 0);
	if (!s) return;
	if (!pot) {
		say(room, `${s.name} finds nothing to snatch at ${t.title}.`);
		return noteCrime(room, job.seat, { kind: 'robpot', ok: true, amount: 0, xp: 0, table: t.title });
	}
	if (job.ok) {
		// Everyone who collected from this pot gives it up: it counts as a loss for them.
		for (const k of hand) {
			const o = room.seats[k];
			const got = o.stack - o.mark + putIn(room, k);
			if (got > 0) o.stack -= got;
		}
		gainDirty(room, job.seat, pot);
		const up = earn(room, job.seat, C.xp);
		say(room, `Pot robbed at ${t.title}! Someone grabs the ${pot} before anyone can collect.`);
		noteNews(room, { kind: 'potRobbed', table: t.title, amount: pot });
		return noteCrime(room, job.seat, { kind: 'robpot', ok: true, amount: pot, xp: C.xp, levelUp: up, table: t.title });
	}
	// Caught: a fine as big as the pot, split by what each player put in.
	let short = 0;
	for (const [k, n] of put) short += fine(room, job.seat, n, room.seats[k].name).short;
	const ms = jail(room, job.seat, C, now, short);
	say(room, `${s.name} grabs for the pot at ${t.title} and gets caught: a ${pot} fine to the players and ${duration(ms)} in jail.`);
	noteNews(room, { kind: 'potCaught', seat: job.seat, table: t.title, amount: pot });
	return noteCrime(room, job.seat, { kind: 'robpot', ok: false, ms, fine: pot, short, table: t.title });
}

// Pot robberies whose table's hand is over. `done` says which seats settle now.
function resolvePotJobs(room, done, now) {
	for (const job of room.bank.potJobs.slice()) {
		const t = table(room, job.table);
		if (!t) {
			room.bank.potJobs = room.bank.potJobs.filter((j) => j !== job);
			continue;
		}
		if (t.G.live(t.g)) continue;
		room.bank.potJobs = room.bank.potJobs.filter((j) => j !== job);
		if (t.dealt !== job.hand) continue; // the hand got away (the table started over)
		const hand = room.seats.map((s, k) => (s && done[k] && s.round && tableOf(room, k) === t ? k : -1)).filter((k) => k >= 0);
		snatch(room, job, hand, now);
	}
}

// ---------- the gun ----------

// A Don buys the gun under the bar's counter, with dirty money only (room.js: on the floor).
export function buyGun(room, i, now = Date.now()) {
	const s = room.seats[i];
	if (!s || s.dead) throw new Error('No such seat.');
	if (jailed(s, now)) throw new Error("You're in jail.");
	if (levelOf(xpOf(s)) < GUN.level) throw new Error(`The barman only sells that to a ${LEVELS[GUN.level][0]}.`);
	if (s.gun) throw new Error('You already have one.');
	const price = gunPrice(room);
	if (dirty(s) < price) throw new Error(`It costs ${price} in dirty money. You have ${dirty(s)}.`);
	s.dirty -= price;
	move(room, i, -price);
	s.gun = true;
	say(room, `The barman slides something heavy across the counter to ${s.name}.`);
}

// Who seat i could shoot: anyone else alive. Checks the crime rules; room.js ends the night.
export function needShot(room, i, j, now = Date.now()) {
	const s = needCrime(room, i, now);
	if (!s.gun) throw new Error('You need a gun. The bar sells one to a Don.');
	const o = room.seats[j];
	if (!o || j === i || o.dead) throw new Error('Pick someone else.');
	return [s, o];
}

// News the floor shows as a banner: cheats caught, bounties collected, a lighter wallet.
// `only` limits who sees it.
export function noteNews(room, item) {
	const n = room.news || (room.news = []);
	n.push({ id: room.bank.nextId++, ...item });
	if (n.length > 20) n.shift();
}

// The last few crimes, so the player's screen can play how it went.
function noteCrime(room, i, result) {
	const c = room.bank.crimes || (room.bank.crimes = []);
	c.push({ id: room.bank.nextId++, seat: i, ...result });
	if (c.length > 20) c.shift();
	return result;
}

// When the next jail sentence ends, or 0.
export function nextRelease(room, now = Date.now()) {
	const t = room.seats.filter((s) => jailed(s, now) && s.jailUntil - now < FOREVER_MS / 2).map((s) => s.jailUntil);
	return t.length ? Math.min(...t) : 0;
}

// ---------- hands ----------

// Notes the stacks of the seats dealt in (all of them if `seats` is left out).
// `round` says they were dealt into a hand at their table (not just in a coin flip).
export function markRound(room, seats) {
	for (const i of seats ?? room.seats.keys()) {
		const s = room.seats[i];
		if (!s) continue;
		s.mark = s.stack;
		s.round = true;
	}
}

// Once a seat's hand is over: losses use up loaned chips, wins pay debts, loans come due.
// Seats whose table still has a hand going wait for it.
// Dirty chips: a loss spends them first; a win washes what you put in that someone matched.
export function settleRound(room, now = Date.now()) {
	const done = room.seats.map((s, i) => !!s && s.mark != null && !inLiveHand(room, i));
	if (!done.some(Boolean)) return null;
	resolvePotJobs(room, done, now);
	const deltas = room.seats.map((s, i) => (done[i] ? s.stack - s.mark : 0));
	const put = room.seats.map((s, i) => (done[i] && s.round ? putIn(room, i) : 0));
	// Only what someone matched washes: an all-in nobody called comes back as dirty as it went.
	const matched = room.seats.map((s, i) => (done[i] && s.round ? calledIn(room, i) : 0));
	room.seats.forEach((s, i) => {
		if (!done[i]) return;
		if (s.round && put[i] > 0) Bar.cool(s); // a hand you played
		delete s.mark;
		delete s.round;
	});
	const st = room.bank.settings;
	room.seats.forEach((s, i) => {
		if (!done[i]) return;
		const d = deltas[i];
		let lost = Math.max(0, -d);
		if (s.dirty) {
			if (d < 0) {
				const burn = Math.min(s.dirty, lost, put[i]);
				s.dirty -= burn;
				lost -= burn;
			} else if (d > 0 && matched[i]) {
				const washed = Math.min(s.dirty, matched[i]);
				s.dirty -= washed;
				const t = tableOf(room, i);
				noteNews(room, { kind: 'washed', seat: i, amount: washed, table: t ? t.id : null, only: [i] });
			}
		}
		if (d > 0) garnish(room, i, d);
		const L = s.loan;
		if (!L) return;
		if (lost > 0) {
			const burn = Math.min(lost, L.left);
			L.left -= burn;
			L.spent += burn;
		}
		if (L.kind === 'gamble') {
			if (cash(s) >= L.owed) {
				payTo(room, i, L.from, L.owed);
				s.loan = null;
				say(room, `${s.name} wins the gamble and pays ${lenderName(L.from)} only ${L.owed}. The rest is theirs.`);
				notePaidOff(room, i, L.from, 'gamble');
				return;
			}
			if (L.spent >= L.window) {
				L.kind = 'loan';
				L.owed = Math.ceil(L.amount * st.penalty);
				say(room, `${s.name} misses the gamble and now owes ${lenderName(L.from)} ${L.owed}.`);
			}
		}
		if (L.kind === 'loan' && L.left === 0) {
			const paid = Math.min(cash(s), L.owed);
			payTo(room, i, L.from, paid);
			const rest = L.owed - paid;
			s.loan = null;
			if (rest > 0) {
				debtsOf(s).push({ to: L.from, amount: rest });
				say(room, `${s.name}'s loan from ${lenderName(L.from)} is due. They pay ${paid} and ${rest} becomes a debt.`);
			} else {
				say(room, `${s.name}'s loan from ${lenderName(L.from)} is due and paid: ${paid}.`);
				notePaidOff(room, i, L.from, 'loan');
			}
		}
	});
	return { done, deltas };
}

// A cut of every win goes to each debt, oldest first, up to the cap.
function garnish(room, i, won) {
	const s = room.seats[i];
	const debts = debtsOf(s);
	if (!debts.length) return;
	const st = room.bank.settings;
	let budget = Math.floor(won * st.garnishCap);
	for (const d of debts) {
		const cut = Math.min(Math.floor(won * st.garnish), d.amount, budget, cash(s));
		if (cut <= 0) continue;
		payTo(room, i, d.to, cut);
		d.amount -= cut;
		budget -= cut;
		say(room, `${cut} of ${s.name}'s win goes to ${lenderName(d.to)}${d.amount ? ` (${d.amount} left)` : ', debt paid off'}.`);
		if (!d.amount) notePaidOff(room, i, d.to, 'debt');
	}
	s.debts = debts.filter((d) => d.amount > 0);
}

// ---------- the view ----------

// The crime menu as seat i sees it: every crime with its numbers at today's stakes and its odds
// at i's level (bonus: what the levels above the crime's own add).
function crimeMenu(room, level) {
	return Object.fromEntries(
		Object.entries(room.bank.settings.crimes).map(([kind, C]) => [
			kind,
			{ title: C.title, level: C.level, odds: oddsAt(C, level), bonus: oddsAt(C, level) - oddsAt(C, C.level), take: C.take, fine: C.fine, share: C.share, min: C.min, fineX: C.fineX, jail: C.jail, xp: C.xp, target: C.target || null },
		]),
	);
}

export function bankView(room, viewer, now = Date.now()) {
	const st = room.bank.settings;
	const me = room.seats[viewer];
	const seat = (s, i) =>
		s && {
			loaned: loaned(s),
			owes: owes(room, i),
			debts: debtsOf(s).map((d) => ({ to: lenderName(d.to), amount: d.amount })),
			jailMs: jailed(s, now) ? s.jailUntil - now : 0,
			broke: s.stack === 0 && !s.loan && !banked(s),
		};
	const offers = room.bank.offers
		.filter((o) => o.to === viewer || o.from === viewer)
		.map((o) => ({ id: o.id, from: o.from, to: o.to, amount: o.amount, kind: o.kind, rate: o.rate, owed: o.owed, window: o.window }));
	const job = room.bank.potJobs.find((j) => j.seat === viewer);
	const xp = xpOf(me);
	const level = levelOf(xp);
	return {
		seats: room.seats.map(seat),
		requests: Object.entries(room.bank.requests).map(([i, r]) => ({ seat: Number(i), amount: r.amount, no: r.no.slice() })),
		offers,
		crimes: (room.bank.crimes || []).filter((c) => c.seat === viewer).slice(-3).map((c) => ({ ...c })),
		me: me && {
			cash: cash(me),
			dirty: dirty(me),
			banked: banked(me),
			broke: broke(room, viewer, now),
			busy: busy(room, viewer),
			loan: me.loan && { ...me.loan, from: lenderName(me.loan.from) },
			owedTo: owedTo(room, viewer),
			asking: room.bank.requests[viewer] ? room.bank.requests[viewer].amount : 0,
			overLimit: overLimit(room, viewer),
			jobs: me.jobs || 0,
			xp,
			level,
			next: LEVELS[level + 1] ? LEVELS[level + 1][1] : null,
			crimeBlock: crimeBlock(room, viewer, now),
			waiting: job ? table(room, job.table).title : null,
			pickable: pickable(room, viewer, now),
			lastMark: me.lastMark ?? null,
			pockets: Object.fromEntries(pickable(room, viewer, now).map((j) => [j, inHand(room.seats[j])])), // what each mark has in hand
			robbable: robbable(room, viewer),
			gun: !!me.gun,
			dead: !!me.dead,
		},
		levels: LEVELS,
		crimeMenu: crimeMenu(room, level),
		gun: { level: GUN.level, price: gunPrice(room) },
		limit: st.limit * room.startStack,
		garnish: st.garnish,
		garnishCap: st.garnishCap,
		penalty: st.penalty,
		maxRate: st.maxRate,
		tiers: TIERS,
	};
}
