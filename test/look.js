// A preview of each screen's look, from a room built with the real rules and no network.
// test/look.html?screen=floor|panel|poker|stud|draw|bj|dice|bank|jail|bar|crime|hustle|loaded|paper|wash
import * as R from '../js/room.js';
import * as B from '../js/bank.js';
import { $, startCards, endCards } from '../js/ui.js';

// panel: the floor screen drawn by the app itself, side panel and all.
const asked = new URLSearchParams(location.search).get('screen') || 'floor';
const screen = asked === 'panel' ? 'floor' : asked;
const html = await (await fetch('index.html')).text();
const doc = new DOMParser().parseFromString(html, 'text/html');
document.body.append(...doc.body.children);
$('lobby').hidden = screen !== 'lobby';
$('game').hidden = screen === 'lobby';
if (screen === 'lobby') {
	await import('../js/app.js');
	throw 'lobby';
}

const { renderFloor } = await import('../js/ui-floor.js');
const { renderPoker } = await import('../js/ui-poker.js');
const { renderDice } = await import('../js/ui-dice.js');
const { renderBank, openBank } = await import('../js/ui-bank.js');
const { renderBar, openBar, renderHustle } = await import('../js/ui-bar.js');

const r = R.newRoom(screen === 'poker' ? { tables: ['poker', 'stud', 'dice'] } : {}); // Hold'em is off the floor
const people = [['Sam', 'berry'], ['Alex', 'kuma'], ['Jo', 'plum'], ['Rin', 'jazz'], ['Max', 'pops'], ['Lee', 'mochi'], ['Kit', 'ribbit'], ['Ash', 'biscuit']];
people.forEach(([n, l], i) => R.addPlayer(r, 'id' + i, n, l));
for (const n of ['Bot Fox', 'Bot Panda', 'Bot Otter', 'Bot Koala', 'Bot Tiger', 'Bot Frog', 'Bot Owl']) R.addPlayer(r, 'bot:' + n, n);
const go = (i, msg) => R.request(r, i, msg, 0);
const ctx = { isHost: true, act() {}, removeSeat() {} };

if (screen === 'hustle') {
	r.seats[0].cards = { peek: 1, sleeve: 1, loaded: 1 };
	for (const i of [0, 1, 2, 3]) R.sit(r, i, 'stud');
	R.request(r, 4, { t: 'bounty', on: 1, amount: 300 }, 0);
	R.deal(r, 'stud');
	const g = R.table(r, 'stud').g;
	while (g.hand.toAct !== 0) go(g.hand.toAct, { t: 'game', table: 'stud', move: 'call' });
}
if (screen === 'loaded') {
	r.seats[5].cards = { loaded: 1, mull: 1 };
	for (const i of [5, 4, 6]) R.sit(r, i, 'dice');
	R.table(r, 'dice').g.shooter = 5;
	R.deal(r, 'dice');
	go(5, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	go(4, { t: 'game', table: 'dice', move: 'fade', amount: 100 });
}
if (screen === 'bar') {
	r.seats[0].cards = { peek: 1, sleeve: 1 };
	R.request(r, 2, { t: 'bounty', on: 1, amount: 250 }, 0);
}
if (screen === 'crime') {
	r.seats[0].stack = 0;
	r.seats[0].banked = 800;
	Object.assign(r.seats[0], { xp: 52, jobs: 14 });
	for (const i of [1, 2, 3]) R.sit(r, i, 'stud');
	R.deal(r, 'stud');
}
if (screen === 'bar' || screen === 'hustle') Object.assign(r.seats[0], { xp: 95, heat: 2, dirty: 400, stack: 1400 });
if (screen === 'wash') {
	// A pot won with dirty chips in it: the screen shows "Washed".
	r.seats[0].dirty = 300;
	Object.assign(r.seats[1], { xp: 20 });
	for (const i of [0, 1, 2]) R.sit(r, i, 'stud');
	R.deal(r, 'stud');
	const g = R.table(r, 'stud').g;
	go(g.hand.toAct, { t: 'game', table: 'stud', move: 'call' });
}
if (screen === 'paper') {
	for (const i of [1, 2, 3]) R.sit(r, i, 'stud');
	R.deal(r, 'stud');
	r.seats[2].banked = 1500;
	Object.assign(r.seats[0], { xp: 90, gun: true, stack: 0, banked: 400 });
	go(0, { t: 'shoot', on: 3 });
}
if (screen === 'poker' || screen === 'stud' || screen === 'floor') {
	const id = screen === 'poker' ? 'poker' : 'stud';
	if (screen === 'floor') R.request(r, 3, { t: 'bounty', on: 1, amount: 400 }, 0);
	for (const i of [0, 1, 2, 3, 8, 9]) R.sit(r, i, id);
	R.deal(r, id);
	const g = R.table(r, id).g;
	// A few moves so there are bets on the felt.
	for (let k = 0; k < 3 && g.hand; k++) {
		const who = g.hand.toAct;
		go(who, { t: 'game', table: id, move: k === 1 ? 'fold' : 'call' });
	}
}
if (screen === 'dice' || screen === 'floor') {
	for (const i of [4, 5, 6, 10]) R.sit(r, i, 'dice');
	R.deal(r, 'dice');
	const g = R.table(r, 'dice').g;
	const sh = g.r.shooter;
	go(sh, { t: 'game', table: 'dice', move: 'stake', amount: 100 });
	for (const j of g.r.faders) if (j !== sh && g.r.phase === 'fade') go(j, { t: 'game', table: 'dice', move: 'fade', amount: 50 });
	if (g.r.phase === 'roll') go(sh, { t: 'game', table: 'dice', move: 'roll' });
}
if (screen === 'draw' || screen === 'floor') {
	// Seat 0 is at the draw: the first round is called around until it's their turn to swap.
	for (const i of screen === 'draw' ? [0, 8, 9] : [11, 12]) R.sit(r, i, 'draw');
	R.deal(r, 'draw');
	const g = R.table(r, 'draw').g;
	for (let n = 0; n < 20 && g.hand.phase !== 'done' && !(g.hand.phase === 'the draw' && g.hand.toAct === (screen === 'draw' ? 0 : -9)); n++) {
		const i = g.hand.toAct;
		if (g.hand.phase === 'the draw') go(i, { t: 'game', table: 'draw', move: 'draw', cards: [0, 1] });
		else go(i, { t: 'game', table: 'draw', move: R.viewFor(r, i).legal.check ? 'check' : 'call' });
	}
}
if (screen === 'bj' || screen === 'floor') {
	for (const i of screen === 'bj' ? [0, 3] : [13, 14]) R.sit(r, i, 'bj');
	R.deal(r, 'bj');
}
if (screen === 'floor') {
	R.watch(r, 7, 'stud');
	r.seats[5].connected = false;
}
if (screen === 'bank' || screen === 'jail' || screen === 'floor') {
	r.seats[screen === 'floor' ? 7 : 0].stack = 0;
	if (screen === 'floor') R.stopWatching(r, 7);
}
if (screen === 'jail' || screen === 'floor') r.seats[screen === 'floor' ? 6 : 0].jailUntil = Date.now() + 120000;
if (screen === 'floor') {
	R.leave(r, 6);
	R.tidy(r);
}

if (asked === 'panel') {
	// Someone broke asks the room for money: the note in the bottom-left corner.
	r.seats[7].stack = 500;
	r.bank.requests[13] = { amount: 300, no: [] }; // everyone else is mid-hand, so set it directly
}
const v = R.viewFor(r, screen === 'floor' ? 7 : screen === 'dice' || screen === 'loaded' ? 5 : 0);
window.view = v;
if (screen === 'paper' || asked === 'panel') {
	if (asked === 'panel') {
		Object.assign(r.seats[7], { xp: 3, jobs: 4, banked: 850, dirty: 120, stack: 120 });
	}
	const { preview } = await import('../js/app.js');
	preview(v);
	if (asked === 'panel') {
		// News comes after the first view: someone pays off what they owed you.
		B.noteNews(r, { kind: 'paid', seat: 2, what: 'debt', only: [7] });
		preview(R.viewFor(r, 7));
	}
	document.body.dataset.ready = '1';
	throw 'paper';
}
const t = v.table;
$('floor-view').hidden = !!t || ['bank', 'jail', 'crime'].includes(screen);
$('game').classList.toggle('on-floor', !t && !['bank', 'jail', 'crime'].includes(screen));
$('table-view').hidden = !t;
if (t) {
	$(t.game === 'dice' ? 'dice-table' : 'poker-table').hidden = false;
	startCards();
	(t.game === 'dice' ? renderDice : renderPoker)(v, ctx);
	endCards();
} else if (screen === 'floor') renderFloor(v, { sit() {}, bank() {}, bar() {}, pick() {} });
renderBank(v, () => {});
if (screen === 'bank' || screen === 'jail' || screen === 'crime') openBank();
if (t) renderHustle(v, () => {});
if (screen === 'wash') (await import('../js/ui-crime.js')).washPop(300);
if (screen === 'bar') {
	$('floor-view').hidden = true;
	renderBar(v, () => {});
	openBar();
}
document.body.dataset.ready = '1';
