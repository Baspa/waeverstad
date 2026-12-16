/*
 * Turns the sheets of the programme template (Dagen, Locaties, Programma)
 * into schedule data for the renderer, and checks it on the way.
 *
 *   WaeverstadImport.fromBook(book) -> { data, errors, warnings, stats, grid?, sheet? }
 *   WaeverstadImport.fromSheets(sheets) -> { data, errors, warnings, stats }
 *
 * fromBook takes the output of WaeverstadXlsx.readBook() and picks the
 * template when the file has its tabs, otherwise the old timetable grid
 * (import-grid.js, temporary). fromSheets takes WaeverstadXlsx.read().
 * Errors and warnings are { sheet, row, message } with Dutch messages for the
 * person who filled it in.
 *
 * Used by the WordPress admin page (assets/admin.js) and the demo prototype.
 */
(function (root) {
	'use strict';

	var DAYPARTS = {
		afternoon: { label: 'Middag', from: '13:00', to: '19:00' },
		evening: { label: 'Avond', from: '19:00', to: '24:00' }
	};
	var WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
	var WEEKDAY_SHORT = { zo: 0, ma: 1, di: 2, wo: 3, do: 4, vr: 5, za: 6 };
	var MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

	// Column headers we recognise (lower case, without the part in brackets).
	var COLUMNS = {
		Dagen: { dag: ['dag'], datum: ['datum'], titel: ['titel', 'thema', 'naam'], onderdelen: ['onderdelen', 'onderdeel'], ondertitel: ['ondertitel', 'met', 'extra regel'], label: ['label', 'leeftijd', '18+'] },
		Locaties: { naam: ['naam', 'locatie'], soort: ['soort', 'type'], waar: ['waar', 'plek', 'adres'] },
		Programma: { dag: ['dag'], locatie: ['locatie', 'podium', 'plek'], van: ['van', 'begin', 'start', 'dagdeel'], tot: ['tot', 'eind', 'einde'], naam: ['naam', 'act', 'titel', 'artiest'], met: ['met', 'extra regel', 'ondertitel'], label: ['label', 'leeftijd', '18+'], bijzonder: ['bijzonder', 'rode vlag', 'highlight'] }
	};
	var REQUIRED = { Dagen: ['dag', 'datum', 'titel'], Locaties: ['naam', 'soort'], Programma: ['dag', 'locatie', 'van', 'tot', 'naam'] };

	function normalise(text) {
		return String(text).toLowerCase().replace(/\(.*?\)/g, '').replace(/[:*]/g, '').replace(/\s+/g, ' ').trim();
	}

	function text(value) {
		if (value === null || value === undefined) return '';
		return String(value).trim();
	}

	function pad2(n) { return (n < 10 ? '0' : '') + n; }

	// "19:30", "19.30", "19.30u", "19u", "19" or an Excel time (fraction of a day). Returns minutes.
	function parseTime(value) {
		if (typeof value === 'number') {
			if (!(value >= 0)) return null;
			if (value === 1) return 1440;
			var whole = Math.floor(value);
			if (whole > 0 && Math.abs(value - whole) < 1e-9) return null; // a date without a time
			var minutes = Math.round((value - whole) * 1440);
			return minutes;
		}
		var t = text(value).toLowerCase().replace(/\s+/g, '');
		var m = t.match(/^(\d{1,2})(?:[:.,](\d{2}))?(?:[:.]\d{2})?(?:u|uur)?$/);
		if (!m) return null;
		var h = +m[1];
		var min = m[2] === undefined ? 0 : +m[2];
		if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
		return h * 60 + min;
	}

	function formatTime(minutes) { return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60); }

	function daypartOf(value) {
		var t = text(value).toLowerCase().replace(/\s+/g, ' ');
		if (t === 'middag') return 'afternoon';
		if (t === 'avond') return 'evening';
		if (/^(de )?hele ?dag$/.test(t) || /^middag ?(\+|en|\/|&) ?avond$/.test(t)) return 'allday';
		return null;
	}

	function weekdayOf(value) {
		var t = text(value).toLowerCase().replace(/\.$/, '');
		var i = WEEKDAYS.indexOf(t);
		if (i >= 0) return i;
		return t in WEEKDAY_SHORT ? WEEKDAY_SHORT[t] : -1;
	}

	function isoDate(y, m, d) {
		var date = new Date(Date.UTC(y, m - 1, d));
		if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
		return y + '-' + pad2(m) + '-' + pad2(d);
	}

	// An Excel date (serial number) or "4-2-2027", "4/2/2027", "2027-02-04", "4 februari 2027".
	function parseDate(value) {
		if (typeof value === 'number') {
			if (value < 1 || value > 100000) return null;
			var date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
			return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
		}
		var t = text(value).toLowerCase().replace(/^[a-z]+dag\s+/, '');
		var m;
		if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return isoDate(+m[1], +m[2], +m[3]);
		if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) return isoDate(+m[3], +m[2], +m[1]);
		if ((m = t.match(/^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/))) {
			var month = MONTHS.findIndex(function (name) { return name === m[2] || name.slice(0, 3) === m[2].slice(0, 3); });
			return month < 0 ? null : isoDate(+m[3], month + 1, +m[1]);
		}
		return null;
	}

	function formatDate(iso) {
		var p = iso.split('-');
		return +p[2] + '-' + +p[1] + '-' + p[0];
	}

	function weekdayOfIso(iso) {
		var p = iso.split('-');
		return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
	}

	function yes(value) {
		if (value === true) return true;
		if (value === false || value === null || value === undefined) return false;
		var t = text(value).toLowerCase();
		if (t === '' || t === 'nee' || t === 'n' || t === 'no' || t === '0' || t === 'false' || t === 'onwaar') return false;
		if (t === 'ja' || t === 'j' || t === 'x' || t === 'yes' || t === '1' || t === 'true' || t === 'waar') return true;
		return null;
	}

	function slug(name) {
		return name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
	}

	function quote(value) { return '‘' + value + '’'; }

	// Messages per tab (Dagen and Locaties first: their mistakes cause follow-up ones in Programma), then by row.
	var SHEET_ORDER = ['Dagen', 'Locaties', 'Programma'];
	function inReadingOrder(list) {
		return list.slice().sort(function (a, b) {
			return (SHEET_ORDER.indexOf(a.sheet) - SHEET_ORDER.indexOf(b.sheet)) || ((a.row || 0) - (b.row || 0));
		});
	}

	function fromSheets(sheets) {
		var errors = [];
		var warnings = [];
		function error(sheet, row, message) { errors.push({ sheet: sheet, row: row, message: message }); }
		function warn(sheet, row, message) { warnings.push({ sheet: sheet, row: row, message: message }); }

		// Find the sheets (case-insensitive) and map their header row to our column names.
		var byName = {};
		Object.keys(sheets).forEach(function (name) { byName[normalise(name)] = sheets[name]; });
		var tables = {};
		['Dagen', 'Locaties', 'Programma'].forEach(function (sheet) {
			var rows = byName[sheet.toLowerCase()];
			if (!rows) { error(sheet, null, 'Het tabblad ' + quote(sheet) + ' ontbreekt. Gebruik het voorbeeldbestand als basis.'); return; }
			if (!rows.length) { error(sheet, null, 'Het tabblad ' + quote(sheet) + ' is leeg.'); return; }
			var header = rows[0];
			var columns = {};
			Object.keys(header.cells).forEach(function (column) {
				var label = normalise(header.cells[column]);
				Object.keys(COLUMNS[sheet]).forEach(function (key) {
					if (!(key in columns) && COLUMNS[sheet][key].indexOf(label) >= 0) columns[key] = column;
				});
			});
			var missing = REQUIRED[sheet].filter(function (key) { return !(key in columns); });
			if (missing.length) {
				error(sheet, header.row, 'De kolom' + (missing.length > 1 ? 'men ' : ' ') + missing.map(function (k) { return quote(k.charAt(0).toUpperCase() + k.slice(1)); }).join(', ') + ' ontbreekt in de kopregel.');
				return;
			}
			tables[sheet] = rows.slice(1).map(function (r) {
				var record = { row: r.row };
				Object.keys(columns).forEach(function (key) { record[key] = r.cells[columns[key]]; });
				return record;
			});
		});
		if (errors.length) return { data: null, errors: errors, warnings: warnings, stats: null };

		// Locations
		var locations = [];
		var locationByName = {};
		var ids = {};
		tables.Locaties.forEach(function (r) {
			var name = text(r.naam);
			if (!name) { if (text(r.soort) || text(r.waar)) error('Locaties', r.row, 'Vul een naam in.'); return; }
			var kind = text(r.soort).toLowerCase();
			kind = kind === 'podium' ? 'stage' : kind === 'horeca' ? 'bar' : '';
			if (!kind) { error('Locaties', r.row, quote(name) + ': vul bij Soort ' + quote('podium') + ' of ' + quote('horeca') + ' in.'); return; }
			if (locationByName[name.toLowerCase()]) { error('Locaties', r.row, quote(name) + ' staat er twee keer in.'); return; }
			var id = slug(name) || 'locatie';
			var unique = id;
			for (var n = 2; ids[unique]; n++) unique = id + '-' + n;
			ids[unique] = true;
			var location = { id: unique, name: name, kind: kind };
			if (text(r.waar)) location.where = text(r.waar);
			locations.push(location);
			locationByName[name.toLowerCase()] = location;
		});
		if (!locations.length && !errors.length) error('Locaties', null, 'Er staan nog geen locaties in.');

		// Days and their themes
		var days = {};
		tables.Dagen.forEach(function (r) {
			var dayText = text(r.dag);
			if (!dayText) { if (text(r.titel) || text(r.datum)) error('Dagen', r.row, 'Vul de dag in, zoals ' + quote('maandag') + '.'); return; }
			var weekday = weekdayOf(dayText);
			if (weekday < 0) { error('Dagen', r.row, quote(dayText) + ' is geen dag. Schrijf de dag voluit, zoals ' + quote('maandag') + '.'); return; }
			var key = WEEKDAYS[weekday];
			var day = days[key] || (days[key] = { name: key, date: null, row: r.row, themes: [], items: [] });

			if (text(r.datum) !== '') {
				var iso = parseDate(r.datum);
				if (!iso) error('Dagen', r.row, quote(text(r.datum)) + ' is geen datum. Schrijf hem als 4-2-2027.');
				else if (weekdayOfIso(iso) !== weekday) error('Dagen', r.row, formatDate(iso) + ' is een ' + WEEKDAYS[weekdayOfIso(iso)] + ', geen ' + key + '.');
				else if (day.date && day.date !== iso) error('Dagen', r.row, key.charAt(0).toUpperCase() + key.slice(1) + ' heeft twee verschillende datums: ' + formatDate(day.date) + ' en ' + formatDate(iso) + '.');
				else day.date = iso;
			}

			var title = text(r.titel);
			var parts = text(r.onderdelen).split(/\s*[\n;,]\s*/).filter(Boolean);
			if (!title && (parts.length || text(r.ondertitel) || text(r.label))) { error('Dagen', r.row, 'Vul een titel in voor ' + key + '.'); return; }
			if (title) {
				var theme = { title: title };
				if (text(r.label)) theme.label = text(r.label);
				if (parts.length) theme.parts = parts;
				if (text(r.ondertitel)) theme.with = text(r.ondertitel);
				day.themes.push(theme);
			}
		});
		Object.keys(days).forEach(function (key) {
			if (!days[key].date) error('Dagen', days[key].row, 'Vul bij ' + key + ' een datum in.');
		});

		// Programme
		var acts = 0;
		tables.Programma.forEach(function (r) {
			var dayText = text(r.dag);
			var where = text(r.locatie);
			var name = text(r.naam);
			if (!dayText && !where && !name && text(r.van) === '' && text(r.tot) === '') return;
			if (!name) { error('Programma', r.row, 'Vul de naam van de act in.'); return; }
			var label = quote(name);

			var weekday = weekdayOf(dayText);
			var day = weekday >= 0 ? days[WEEKDAYS[weekday]] : null;
			if (!dayText) { error('Programma', r.row, label + ': vul de dag in.'); return; }
			if (!day) { error('Programma', r.row, label + ': ' + quote(dayText) + ' staat niet in het tabblad Dagen.'); return; }

			var location = locationByName[where.toLowerCase()];
			if (!where) { error('Programma', r.row, label + ': vul de locatie in.'); return; }
			if (!location) { error('Programma', r.row, label + ': locatie ' + quote(where) + ' staat niet in het tabblad Locaties.'); return; }

			var highlight = yes(r.bijzonder);
			if (highlight === null) { error('Programma', r.row, label + ': vul bij Bijzonder ' + quote('ja') + ' in of laat het leeg.'); return; }

			var item = { location: location.id, title: name };
			if (location.kind === 'bar') {
				var daypart = daypartOf(r.van);
				if (!daypart || text(r.tot) !== '') {
					error('Programma', r.row, label + ': ' + location.name + ' is horeca. Vul bij Van ' + quote('middag') + ', ' + quote('avond') + ' of ' + quote('hele dag') + ' in en laat Tot leeg.');
					return;
				}
				if (highlight) { error('Programma', r.row, label + ': een rode vlag (Bijzonder) kan alleen op een podium.'); return; }
				item.daypart = daypart;
			} else {
				if (daypartOf(r.van)) { error('Programma', r.row, label + ': ' + location.name + ' is een podium. Vul bij Van en Tot tijden in, zoals 19:30.'); return; }
				var from = parseTime(r.van);
				var to = parseTime(r.tot);
				if (from === null) { error('Programma', r.row, label + ': ' + quote(text(r.van)) + ' is geen begintijd. Schrijf hem als 19:30.'); return; }
				if (to === null) { error('Programma', r.row, label + ': ' + quote(text(r.tot)) + ' is geen eindtijd. Schrijf hem als 20:00.'); return; }
				if (to === 0) to = 1440; // 00:00 as an end time means midnight
				if (from >= 1440) { error('Programma', r.row, label + ': acts na middernacht passen (nog) niet in de tijdlijn.'); return; }
				if (to <= from) {
					error('Programma', r.row, label + ': de eindtijd ' + formatTime(to % 1440) + ' ligt niet na de begintijd ' + formatTime(from) + (to < 360 ? '. Loopt de act door na middernacht? De tijdlijn stopt om 00:00.' : '.'));
					return;
				}
				item.from = formatTime(from);
				item.to = formatTime(to);
				item.row = r.row;
				if (highlight) item.highlight = true;
			}
			if (text(r.met)) item.with = text(r.met);
			if (text(r.label)) item.label = text(r.label);
			day.items.push(item);
			acts++;
		});

		// Overlapping acts on one stage would sit on top of each other.
		var locationById = {};
		locations.forEach(function (l) { locationById[l.id] = l; });
		Object.keys(days).forEach(function (key) {
			var byStage = {};
			days[key].items.forEach(function (item) { if (item.from) (byStage[item.location] = byStage[item.location] || []).push(item); });
			Object.keys(byStage).forEach(function (id) {
				var list = byStage[id].slice().sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : a.row - b.row; });
				for (var i = 1; i < list.length; i++) {
					var a = list[i - 1], b = list[i];
					if (b.from < a.to) error('Programma', b.row, quote(b.title) + ' (' + b.from + '–' + b.to + ') overlapt op ' + key + ' in ' + locationById[id].name + ' met ' + quote(a.title) + ' (' + a.from + '–' + a.to + ', rij ' + a.row + ').');
				}
			});
			days[key].items.forEach(function (item) { delete item.row; });
		});

		var ordered = Object.keys(days).map(function (k) { return days[k]; }).filter(function (d) { return d.date; })
			.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
		ordered.forEach(function (d) { if (!d.items.length) warn('Dagen', d.row, 'Op ' + d.name + ' staat nog niets in het programma.'); });
		if (!acts && !errors.length) error('Programma', null, 'Er staan nog geen acts in het programma.');

		errors = inReadingOrder(errors);
		warnings = inReadingOrder(warnings);
		if (errors.length) return { data: null, errors: errors, warnings: warnings, stats: null };

		var data = {
			year: +ordered[0].date.slice(0, 4),
			sample: false,
			dayparts: DAYPARTS,
			locations: locations,
			days: ordered.map(function (d) { return { date: d.date, themes: d.themes, items: d.items }; })
		};
		return { data: data, errors: errors, warnings: warnings, stats: { acts: acts, days: ordered.length, locations: locations.length } };
	}

	var TEMPLATE_TABS = ['programma', 'dagen', 'locaties'];

	function fromBook(book) {
		var isTemplate = book.names.some(function (name) { return TEMPLATE_TABS.indexOf(name.trim().toLowerCase()) >= 0; });
		if (!isTemplate) {
			var Grid = typeof module === 'object' && module.exports ? require('./import-grid.js') : root.WaeverstadGrid;
			var gridSheet = Grid && Grid.find(book);
			if (gridSheet) {
				var outcome = Grid.fromBook(book, gridSheet);
				outcome.grid = true;
				return outcome;
			}
			return { data: null, errors: [{ sheet: null, row: null, message: 'Dit is geen invulbestand (met de tabbladen Programma, Dagen en Locaties) en ook geen oud rooster (een rij met tijden zoals 13.00u, met de dagen eronder). Gebruik het voorbeeldbestand als basis.' }], warnings: [], stats: null };
		}
		var sheets = {};
		book.names.forEach(function (name) { sheets[name] = book.sheets[name].rows; });
		return fromSheets(sheets);
	}

	var api = {
		fromBook: fromBook,
		fromSheets: fromSheets,
		parseTime: parseTime,
		parseDate: parseDate,
		// shared with import-grid.js
		helpers: { DAYPARTS: DAYPARTS, WEEKDAYS: WEEKDAYS, text: text, formatTime: formatTime, weekdayOf: weekdayOf, slug: slug, quote: quote, inReadingOrder: inReadingOrder }
	};
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.WaeverstadImport = api;
})(typeof window !== 'undefined' ? window : this);
