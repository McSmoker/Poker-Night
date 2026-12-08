// Tiny test harness shared by the *.test.js files. Works in GJS and in a browser.

const results = [];
export function test(name, fn) {
	try {
		fn();
		results.push([true, name]);
	} catch (e) {
		results.push([false, name, String(e) + '\n' + (e && e.stack ? e.stack : '')]);
	}
}
export function eq(a, b, msg = '') {
	const sa = JSON.stringify(a);
	const sb = JSON.stringify(b);
	if (sa !== sb) throw new Error(`${msg} expected ${sb}, got ${sa}`);
}
export function ok(v, msg = 'expected truthy') {
	if (!v) throw new Error(msg);
}
export function throws(fn, msg = 'expected an error') {
	try {
		fn();
	} catch {
		return;
	}
	throw new Error(msg);
}

export async function report() {
	let failed = 0;
	const lines = [];
	for (const [pass, name, err] of results) {
		lines.push(`${pass ? 'ok  ' : 'FAIL'} ${name}`);
		if (!pass) {
			failed++;
			lines.push('     ' + err.split('\n').join('\n     '));
		}
	}
	lines.push(`${results.length - failed}/${results.length} passed`);
	const out = lines.join('\n');
	if (globalThis.document) {
		document.body.textContent = '';
		const pre = document.createElement('pre');
		pre.textContent = out;
		document.body.append(pre);
	} else {
		print(out);
		if (failed) {
			const System = (await import('system')).default;
			System.exit(1);
		}
	}
}
