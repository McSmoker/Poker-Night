// Small sounds made in the browser with the Web Audio API: no files to download.
// chips (a bet), dice (a roll), win (a cheer for a pot you took), coin (a coin flip), deal (a card).
// The mute button in the top bar turns them off; the choice is remembered.

let ctx = null;
let muted = false;
try { muted = localStorage.getItem('casinonight-mute') === '1'; } catch {}

export const isMuted = () => muted;
export function setMuted(on) {
	muted = !!on;
	try { localStorage.setItem('casinonight-mute', muted ? '1' : '0'); } catch {}
}

// Browsers only allow sound after the page has been clicked; the first click wakes it up.
function audio() {
	if (muted) return null;
	if (!ctx) {
		const AC = window.AudioContext || window.webkitAudioContext;
		if (!AC) return null;
		ctx = new AC();
	}
	if (ctx.state === 'suspended') ctx.resume();
	return ctx.state === 'running' ? ctx : null;
}
addEventListener('pointerdown', () => !muted && audio(), { once: true });

function tone(a, { freq, type = 'sine', at = 0, dur = 0.12, vol = 0.2, slide = 0 }) {
	const t = a.currentTime + at;
	const o = a.createOscillator();
	const g = a.createGain();
	o.type = type;
	o.frequency.setValueAtTime(freq, t);
	if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
	g.gain.setValueAtTime(0.0001, t);
	g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
	g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
	o.connect(g).connect(a.destination);
	o.start(t);
	o.stop(t + dur + 0.02);
}

// A short burst of filtered noise: a click, a clack, a rattle.
function noise(a, { at = 0, dur = 0.05, vol = 0.25, freq = 3000, q = 2 }) {
	const t = a.currentTime + at;
	const n = Math.floor(a.sampleRate * dur);
	const buf = a.createBuffer(1, n, a.sampleRate);
	const d = buf.getChannelData(0);
	for (let k = 0; k < n; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / n) ** 2;
	const src = a.createBufferSource();
	src.buffer = buf;
	const f = a.createBiquadFilter();
	f.type = 'bandpass';
	f.frequency.value = freq;
	f.Q.value = q;
	const g = a.createGain();
	g.gain.value = vol;
	src.connect(f).connect(g).connect(a.destination);
	src.start(t);
}

const SOUNDS = {
	chips(a) {
		for (let k = 0; k < 3; k++) noise(a, { at: k * 0.045, dur: 0.04, vol: 0.3, freq: 4200 + k * 500, q: 6 });
	},
	dice(a) {
		for (let k = 0; k < 6; k++) noise(a, { at: k * 0.06 + Math.random() * 0.02, dur: 0.035, vol: 0.35, freq: 1800 + Math.random() * 900, q: 3 });
		noise(a, { at: 0.42, dur: 0.06, vol: 0.4, freq: 1200, q: 2 });
	},
	win(a) {
		[523, 659, 784, 1047].forEach((f, k) => tone(a, { freq: f, type: 'triangle', at: k * 0.08, dur: 0.22, vol: 0.14 }));
	},
	lose(a) {
		tone(a, { freq: 330, type: 'triangle', dur: 0.35, vol: 0.12, slide: 0.6 });
	},
	coin(a) {
		for (let k = 0; k < 5; k++) tone(a, { freq: 2400 + (k % 2) * 500, type: 'square', at: k * 0.07, dur: 0.04, vol: 0.04 });
		tone(a, { freq: 1900, type: 'triangle', at: 0.45, dur: 0.3, vol: 0.12 });
	},
	sneak(a) {
		for (let k = 0; k < 6; k++) noise(a, { at: k * 0.28, dur: 0.05, vol: 0.12, freq: 700, q: 4 });
	},
	siren(a) {
		for (let k = 0; k < 4; k++) tone(a, { freq: k % 2 ? 660 : 880, type: 'sawtooth', at: k * 0.32, dur: 0.3, vol: 0.06 });
	},
	// The wash: a cash register's bell and drawer.
	register(a) {
		noise(a, { dur: 0.08, vol: 0.25, freq: 900, q: 2 });
		tone(a, { freq: 2093, type: 'triangle', at: 0.1, dur: 0.5, vol: 0.12 });
		tone(a, { freq: 2637, type: 'triangle', at: 0.1, dur: 0.4, vol: 0.06 });
	},
	// A mugshot's camera flash.
	flash(a) {
		noise(a, { dur: 0.04, vol: 0.3, freq: 5000, q: 1 });
		tone(a, { freq: 1800, type: 'sine', at: 0.02, dur: 0.5, vol: 0.05, slide: 0.3 });
	},
	// One shot.
	shot(a) {
		noise(a, { dur: 0.25, vol: 0.9, freq: 400, q: 0.7 });
		noise(a, { at: 0.02, dur: 0.6, vol: 0.25, freq: 150, q: 0.5 });
	},
	deal(a) {
		noise(a, { dur: 0.05, vol: 0.18, freq: 6000, q: 1 });
	},
};

export function play(name) {
	const a = audio();
	if (a && SOUNDS[name]) SOUNDS[name](a);
}
