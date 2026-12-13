/*
 * Prototype page: read an uploaded Excel file in the browser, check it, and
 * replace the timeline with one built from it. Nothing is sent or stored.
 * Reads the template (Programma, Dagen, Locaties) and, for now, also the old
 * timetable grid (import-grid.js).
 * Needs renderer.js, xlsx-reader.js, import.js, import-grid.js and schedule.js.
 */
(function () {
	'use strict';

	var input = document.getElementById('upload-file');
	var zone = document.querySelector('[data-dropzone]');
	var result = document.querySelector('.upload-result');
	var preview = document.getElementById('preview');
	if (!input || !zone || !result || !preview) return;

	var example = preview.innerHTML;   // the server-rendered sample, before schedule.js touches it
	var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	var MAX_SHOWN = 30;

	var ICONS = {
		ok: ['M4.5 12.5l5 5 10-11'],
		error: ['M12 3.5l9.5 16.5h-19z', 'M12 10v4.5', 'M12 17.6v.1']
	};

	function icon(paths) {
		var ns = 'http://www.w3.org/2000/svg';
		var svg = document.createElementNS(ns, 'svg');
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('aria-hidden', 'true');
		svg.setAttribute('focusable', 'false');
		paths.forEach(function (d) {
			var path = document.createElementNS(ns, 'path');
			path.setAttribute('d', d);
			svg.appendChild(path);
		});
		return svg;
	}

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text != null) node.textContent = text;
		return node;
	}

	function heading(kind, text) {
		var h = el('h3');
		h.tabIndex = -1;
		if (ICONS[kind]) h.appendChild(icon(ICONS[kind]));
		h.appendChild(document.createTextNode(text));
		return h;
	}

	function where(item) {
		if (!item.sheet) return '';
		return item.row ? item.sheet + ', rij ' + item.row + ': ' : item.sheet + ': ';
	}

	function messageList(items) {
		var list = el('ul');
		items.slice(0, MAX_SHOWN).forEach(function (item) {
			var li = el('li');
			var prefix = where(item);
			if (prefix) li.appendChild(el('b', '', prefix));
			li.appendChild(document.createTextNode(item.message));
			list.appendChild(li);
		});
		if (items.length > MAX_SHOWN) list.appendChild(el('li', '', 'En nog ' + (items.length - MAX_SHOWN) + ' meldingen.'));
		return list;
	}

	function show(card, focus) {
		result.textContent = '';
		result.appendChild(card);
		if (focus) {
			var h = card.querySelector('h3');
			if (h) h.focus({ preventScroll: true });
			card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
		}
	}

	function button(label, onClick) {
		var b = el('button', '', label);
		b.type = 'button';
		b.addEventListener('click', onClick);
		return b;
	}

	function mount(html) {
		var old = preview.querySelector('[data-wvp]');
		if (old && old.wvpDestroy) old.wvpDestroy();
		// The renderer escapes every value it outputs (checked against the PHP renderer and an XSS test).
		preview.innerHTML = html;
		var root = preview.querySelector('[data-wvp]');
		if (root && window.WaeverstadSchedule) window.WaeverstadSchedule.init(root);
		preview.classList.remove('is-fresh');
		void preview.offsetWidth;
		preview.classList.add('is-fresh');
	}

	function reset() {
		mount(example);
		result.textContent = '';
		input.focus();
	}

	function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

	// The template when it has its tabs; otherwise the old timetable grid, if the file is one.
	function readWorkbook(book) {
		var TEMPLATE_TABS = ['programma', 'dagen', 'locaties'];
		var isTemplate = book.names.some(function (name) { return TEMPLATE_TABS.indexOf(name.trim().toLowerCase()) >= 0; });
		if (!isTemplate) {
			var gridSheet = window.WaeverstadGrid && window.WaeverstadGrid.find(book);
			if (gridSheet) {
				var outcome = window.WaeverstadGrid.fromBook(book, gridSheet);
				outcome.grid = true;
				return outcome;
			}
			return { errors: [{ sheet: null, row: null, message: 'Dit is geen invulbestand (met de tabbladen Programma, Dagen en Locaties) en ook geen oud rooster (een rij met tijden zoals 13.00u, met de dagen eronder). Gebruik het voorbeeldbestand als basis.' }], warnings: [] };
		}
		var sheets = {};
		book.names.forEach(function (name) { sheets[name] = book.sheets[name].rows; });
		return window.WaeverstadImport.fromSheets(sheets);
	}

	async function handle(file) {
		if (!file) return;
		zone.classList.add('is-busy');
		var busy = el('div', 'result result--busy');
		busy.appendChild(heading('', 'Bezig met inlezen…'));
		show(busy, false);

		var outcome;
		try {
			outcome = readWorkbook(await window.WaeverstadXlsx.readBook(await file.arrayBuffer()));
		} catch (err) {
			outcome = { errors: [{ sheet: null, row: null, message: err && err.message ? err.message : 'Het bestand kon niet worden gelezen.' }], warnings: [] };
		}
		zone.classList.remove('is-busy');
		input.value = '';   // choosing the same file again should work

		if (outcome.errors.length) {
			var bad = el('div', 'result result--error');
			bad.appendChild(heading('error', outcome.errors.length === 1 ? 'Eén ding klopt nog niet' : outcome.errors.length + ' dingen kloppen nog niet'));
			bad.appendChild(el('p', '', '‘' + file.name + '’ is niet ingelezen. Pas het bestand aan en kies het opnieuw; de tijdlijn hieronder is niet veranderd.'));
			bad.appendChild(messageList(outcome.errors));
			show(bad, true);
			return;
		}

		mount(window.WaeverstadRenderer.render(outcome.data, { title: 'Programma' }));
		var ok = el('div', 'result result--ok');
		var s = outcome.stats;
		var counts = plural(s.acts, 'act', 'acts') + ' op ' + plural(s.days, 'dag', 'dagen');
		if (outcome.grid) {
			ok.appendChild(heading('ok', 'Oud rooster ingelezen: ' + counts));
			ok.appendChild(el('p', '', '‘' + file.name + '’ (tabblad ‘' + outcome.sheet + '’) staat hieronder als programmapagina, met ' + plural(s.locations, 'locatie', 'locaties') + '. Zo zien bezoekers het.'));
			ok.appendChild(el('p', '', 'Dit is de oude indeling en werkt tijdelijk. De horeca staat niet in dit rooster; die en de onderdelen per dag kunnen alleen in het nieuwe invulbestand.'));
		} else {
			ok.appendChild(heading('ok', 'Ingelezen: ' + counts));
			ok.appendChild(el('p', '', '‘' + file.name + '’ staat hieronder als programmapagina, met ' + plural(s.locations, 'locatie', 'locaties') + '. Zo zien bezoekers het.'));
		}
		if (outcome.warnings.length) {
			ok.appendChild(el('p', '', 'Let op:'));
			ok.appendChild(messageList(outcome.warnings));
		}
		var actions = el('div', 'result-actions');
		actions.appendChild(button('Terug naar het voorbeeld', reset));
		ok.appendChild(actions);
		show(ok, true);
	}

	input.addEventListener('change', function () { handle(input.files && input.files[0]); });

	// Drag and drop onto the zone; a file dropped elsewhere must not navigate away from the page.
	function hasFiles(e) { return e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }
	['dragenter', 'dragover'].forEach(function (type) {
		zone.addEventListener(type, function (e) {
			if (!hasFiles(e)) return;
			e.preventDefault();
			e.dataTransfer.dropEffect = 'copy';
			zone.classList.add('is-over');
		});
	});
	zone.addEventListener('dragleave', function (e) { if (!zone.contains(e.relatedTarget)) zone.classList.remove('is-over'); });
	zone.addEventListener('drop', function (e) {
		if (!hasFiles(e)) return;
		e.preventDefault();
		zone.classList.remove('is-over');
		handle(e.dataTransfer.files[0]);
	});
	window.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
	window.addEventListener('drop', function (e) { if (hasFiles(e)) e.preventDefault(); });
})();
