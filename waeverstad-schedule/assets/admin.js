/*
 * Programma page in WP-admin: reads the chosen Excel file in the browser,
 * shows what is wrong or what will be saved, and posts the programme as JSON.
 * The server checks it again before storing (includes/class-validator.php).
 * Needs import/xlsx-reader.js, import/import.js and import/import-grid.js.
 */
(function () {
	'use strict';

	var form = document.getElementById('wvs-upload-form');
	if (!form || !window.WaeverstadXlsx || !window.WaeverstadImport) return;

	var input = document.getElementById('wvs-file');
	var check = form.querySelector('.wvs-check');
	var scheduleField = form.elements.schedule;
	var nameField = form.elements.file_name;
	var submit = form.querySelector('button[type=submit]');
	var MAX_SHOWN = 30;

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text != null) node.textContent = text;
		return node;
	}

	function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

	function messageList(items) {
		var list = el('ul', 'wvs-list');
		items.slice(0, MAX_SHOWN).forEach(function (item) {
			var li = el('li');
			if (item.sheet) li.appendChild(el('strong', '', item.row ? item.sheet + ', rij ' + item.row + ': ' : item.sheet + ': '));
			li.appendChild(document.createTextNode(item.message));
			list.appendChild(li);
		});
		if (items.length > MAX_SHOWN) list.appendChild(el('li', '', 'En nog ' + (items.length - MAX_SHOWN) + ' meldingen.'));
		return list;
	}

	function show(kind, title, paragraphs, items, itemsIntro) {
		check.textContent = '';
		var box = el('div', 'notice inline ' + (kind === 'ok' ? 'notice-success' : kind === 'error' ? 'notice-error' : 'notice-info'));
		box.appendChild(el('p')).appendChild(el('strong', '', title));
		(paragraphs || []).forEach(function (text) { box.appendChild(el('p', '', text)); });
		if (items && items.length) {
			if (itemsIntro) box.appendChild(el('p', '', itemsIntro));
			box.appendChild(messageList(items));
		}
		check.appendChild(box);
	}

	function clear() {
		scheduleField.value = '';
		nameField.value = '';
		submit.disabled = true;
	}

	input.addEventListener('change', async function () {
		clear();
		var file = input.files && input.files[0];
		if (!file) { check.textContent = ''; return; }
		show('busy', 'Bezig met inlezen…');

		var outcome;
		try {
			outcome = window.WaeverstadImport.fromBook(await window.WaeverstadXlsx.readBook(await file.arrayBuffer()));
		} catch (err) {
			outcome = { errors: [{ sheet: null, row: null, message: err && err.message ? err.message : 'Het bestand kon niet worden gelezen.' }], warnings: [] };
		}

		if (outcome.errors.length) {
			show('error', outcome.errors.length === 1 ? 'Eén ding klopt nog niet' : outcome.errors.length + ' dingen kloppen nog niet',
				['‘' + file.name + '’ is niet ingelezen. Pas het bestand aan en kies het opnieuw.'], outcome.errors);
			return;
		}

		var s = outcome.stats;
		var paragraphs = ['‘' + file.name + '’' + (outcome.grid ? ' (oud rooster, tabblad ‘' + outcome.sheet + '’)' : '') + ': '
			+ plural(s.acts, 'act', 'acts') + ' op ' + plural(s.days, 'dag', 'dagen') + ', ' + plural(s.locations, 'locatie', 'locaties') + '. '
			+ 'Opslaan zet het als concept klaar; op de site komt het pas als je het publiceert.'];
		if (outcome.grid) paragraphs.push('Dit is de oude roosterindeling: de horeca en de onderdelen per dag staan daar niet in.');
		show('ok', 'Klaar om op te slaan', paragraphs, outcome.warnings, 'Let op:');
		scheduleField.value = JSON.stringify(outcome.data);
		nameField.value = file.name;
		submit.disabled = false;
	});

	form.addEventListener('submit', function (event) {
		if (!scheduleField.value) {
			event.preventDefault();
			return;
		}
		submit.disabled = true;
		submit.textContent = 'Bezig met opslaan…';
	});
})();
