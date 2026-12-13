/*
 * Temporary: reads the old timetable workbook ("Tijdschema"), a drawn grid
 * rather than a list, so the association can see their current file on the
 * new timeline while they move to the template.
 *
 *   WaeverstadGrid.find(book) -> name of the first sheet that looks like the grid, or null
 *   WaeverstadGrid.fromBook(book, sheetName, today?) -> { data, errors, warnings, stats, sheet }
 *
 * `book` comes from WaeverstadXlsx.readBook(). How the grid is read:
 * - A header row with times ("11.00u", "11.30u", …) evenly spaced over the
 *   columns; one column is then 15 minutes (or whatever the header says).
 * - A weekday name (Donderdag … Dinsdag) left of the times starts a day. That
 *   row holds the day titles (middag, avond); the rows below it hold the acts.
 * - An act is a cell, usually merged across its time slots.
 * - Text in brackets: a location ("tent", "buiten", "Gij&ik"), a start time
 *   ("22.55u"), "ovb", or anything else, which becomes the line under the name.
 * - Without a location an act takes the one from the day title above it, or
 *   the Waevertent. An orange cell of at most half an hour is a special moment.
 * - The grid has no dates: they follow from the year in the title (carnival
 *   Thursday is 52 days before Easter).
 * The grid is lenient: what can't be placed is left out with a warning, so
 * the rest of the programme still shows.
 */
(function (root) {
	'use strict';

	var node = typeof module === 'object' && module.exports;
	var Import = node ? require('./import.js') : root.WaeverstadImport;
	var Xlsx = node ? require('./xlsx-reader.js') : root.WaeverstadXlsx;
	var h = Import.helpers;

	var CARNIVAL = ['donderdag', 'vrijdag', 'zaterdag', 'zondag', 'maandag', 'dinsdag']; // days after the Thursday
	var LOCATIONS = [
		{ id: 'waevertent', name: 'Waevertent', words: ['tent', 'waevertent', 'feesttent'] },
		{ id: 'buiten', name: 'Buiten podium', where: 'op ’t Waeverplein', words: ['buiten', 'buitenpodium', 'buiten podium', 'plein', 'waeverplein'] },
		{ id: 'gijik', name: 'Gij&Ik', words: ['gij&ik', 'gij & ik', 'gijik', 'gij en ik'] },
		{ id: 'buskens', name: 'Buskens', words: ['buskens'] },
		{ id: 'keizer', name: 'De Keizer', words: ['keizer', 'de keizer'] },
		{ id: 'dientje', name: 'Dientje', words: ['dientje'] }
	];
	var MAIN = 'waevertent';
	var SPECIAL_FILLS = ['FFC000'];                 // orange in the old timetable
	var SPECIAL_MAX = 30;                           // minutes; longer orange blocks are ordinary acts
	var INTERNAL = /^(opbouw|afbouw|ombouw)\b|soundcheck/i;
	var DAY_START = 13 * 60;                        // dayparts run 13:00–24:00

	function locationOf(word) {
		var w = h.text(word).toLowerCase().replace(/\s+/g, ' ');
		for (var i = 0; i < LOCATIONS.length; i++) if (LOCATIONS[i].words.indexOf(w) >= 0) return LOCATIONS[i].id;
		return null;
	}

	function nameOf(id) {
		for (var i = 0; i < LOCATIONS.length; i++) if (LOCATIONS[i].id === id) return LOCATIONS[i].name;
		return id;
	}

	// "Snipperdag: Optocht (buiten + tent)" -> { title: 'Snipperdag: Optocht', places: ['buiten', 'waevertent'], … }
	function parseName(raw) {
		var out = { title: '', places: [], time: null, label: null, extra: [] };
		function place(id) { if (out.places.indexOf(id) < 0) out.places.push(id); }
		out.title = h.text(raw).replace(/\(([^()]*)\)/g, function (all, inner) {
			var content = inner.replace(/\s+/g, ' ').trim();
			if (!content) return ' ';
			var whole = locationOf(content);
			if (whole) { place(whole); return ' '; }
			var parts = content.split(/\s*(?:\+|\/|,|\sen\s)\s*/).filter(Boolean);
			var ids = parts.map(locationOf);
			if (parts.length > 1 && ids.every(Boolean)) { ids.forEach(place); return ' '; }
			if (/\d[.:]\d\d/.test(content) && Import.parseTime(content) !== null) { out.time = Import.parseTime(content); return ' '; }
			if (/^o\.? ?v\.? ?b\.?$/i.test(content)) { out.label = 'o.v.b.'; return ' '; }
			out.extra.push(content);
			return ' ';
		}).replace(/\s+/g, ' ').replace(/\s+([:,])/g, '$1').trim();
		if (!out.title) out.title = out.extra.shift() || h.text(raw);
		return out;
	}

	function isTimeLabel(value) {
		if (typeof value === 'number') return value >= 0 && value < 1;
		return /^\d{1,2}([.:]\d\d)?\s*(u|uur)?$/i.test(h.text(value)) && /[.:u]/i.test(h.text(value));
	}

	// The row with evenly spaced times: { row, col, t, step } with col 1-based and t, step in minutes.
	function header(rows) {
		for (var i = 0; i < Math.min(rows.length, 15); i++) {
			var marks = [];
			Object.keys(rows[i].cells).forEach(function (column) {
				var value = rows[i].cells[column];
				if (!isTimeLabel(value)) return;
				var t = Import.parseTime(value);
				if (t !== null) marks.push({ col: Xlsx.columnIndex(column), t: t });
			});
			if (marks.length < 4) continue;
			marks.sort(function (a, b) { return a.col - b.col; });
			for (var k = 1; k < marks.length; k++) if (marks[k].t <= marks[k - 1].t) marks[k].t += 1440; // 00.00u after 23.30u
			var step = (marks[1].t - marks[0].t) / (marks[1].col - marks[0].col);
			if (!(step > 0)) continue;
			var even = marks.every(function (m) { return Math.abs(marks[0].t + (m.col - marks[0].col) * step - m.t) < 0.5; });
			if (even) return { row: rows[i].row, col: marks[0].col, t: marks[0].t, step: step };
		}
		return null;
	}

	// Rows that start a day: a weekday name left of the times.
	function dayStarts(rows, head) {
		var starts = [];
		rows.forEach(function (r) {
			if (r.row <= head.row) return;
			Object.keys(r.cells).forEach(function (column) {
				if (Xlsx.columnIndex(column) >= head.col || typeof r.cells[column] !== 'string') return;
				var word = r.cells[column].trim().toLowerCase().split(/\s+/)[0];
				if (h.WEEKDAYS.indexOf(word) >= 0) starts.push({ name: word, row: r.row });
			});
		});
		return starts;
	}

	function find(book) {
		for (var i = 0; i < book.names.length; i++) {
			var sheet = book.sheets[book.names[i]];
			var head = header(sheet.rows);
			if (head && dayStarts(sheet.rows, head).length) return book.names[i];
		}
		return null;
	}

	function easter(year) {
		var a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
		var f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), hh = (19 * a + b - d - g + 15) % 30;
		var i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
		var month = Math.floor((hh + l - 7 * m + 114) / 31), day = ((hh + l - 7 * m + 114) % 31) + 1;
		return Date.UTC(year, month - 1, day);
	}

	function carnivalThursday(year) { return easter(year) - 52 * 86400000; }

	function isoOf(ms) { return new Date(ms).toISOString().slice(0, 10); }

	function upcomingYear(today) {
		var now = today || new Date();
		var year = now.getUTCFullYear();
		return now.getTime() > carnivalThursday(year) + 6 * 86400000 ? year + 1 : year;
	}

	function fromBook(book, sheetName, today) {
		var errors = [];
		var warnings = [];
		function warn(row, message) { warnings.push({ sheet: sheetName, row: row, message: message }); }
		var q = h.quote;

		var sheet = book.sheets[sheetName];
		var head = sheet && header(sheet.rows);
		if (!head) return { data: null, errors: [{ sheet: sheetName, row: null, message: 'Er staat geen rij met tijden (zoals 13.00u, 13.30u) in dit tabblad.' }], warnings: [], stats: null };
		function at(col) { return Math.round(head.t + (col - head.col) * head.step); }

		var mergeAt = {};
		sheet.merges.forEach(function (m) { mergeAt[m.top + ':' + m.left] = m; });
		function span(row, col) {
			var m = mergeAt[row + ':' + col];
			return { from: at(col), to: at((m ? m.right : col) + 1) };
		}

		// The year from the title, for the dates.
		var year = null;
		sheet.rows.forEach(function (r) {
			if (year || r.row > head.row) return;
			Object.keys(r.cells).forEach(function (column) {
				var m = /\b(20\d\d)\b/.exec(String(r.cells[column]));
				if (m && !year) year = +m[1];
			});
		});
		if (!year) {
			year = upcomingYear(today);
			warn(null, 'Er staat geen jaartal in de titel. De datums zijn die van carnaval ' + year + '.');
		}
		var thursday = carnivalThursday(year);

		var starts = dayStarts(sheet.rows, head);
		var seen = {};
		var days = [];
		var acts = 0;
		var used = {};

		starts.forEach(function (start, index) {
			var end = index + 1 < starts.length ? starts[index + 1].row : Infinity;
			var label = start.name.charAt(0).toUpperCase() + start.name.slice(1);
			var offset = CARNIVAL.indexOf(start.name);
			if (offset < 0) { warn(start.row, label + ' hoort niet bij carnaval (donderdag t/m dinsdag) en is overgeslagen.'); return; }
			if (seen[start.name]) { warn(start.row, label + ' staat er twee keer in; alleen de eerste is gebruikt (rij ' + seen[start.name] + ').'); return; }
			seen[start.name] = start.row;

			var day = { date: isoOf(thursday + offset * 86400000), themes: [], items: [] };
			var themeSpans = [];
			var rowPlace = {};

			sheet.rows.forEach(function (r) {
				if (r.row < start.row || r.row >= end) return;
				Object.keys(r.cells).forEach(function (column) {
					var col = Xlsx.columnIndex(column);
					var value = r.cells[column];
					if (col >= head.col) return;
					var id = typeof value === 'string' ? locationOf(value) : null;
					if (id) rowPlace[r.row] = id; // a location written in front of a row
				});
			});

			sheet.rows.forEach(function (r) {
				if (r.row < start.row || r.row >= end) return;
				Object.keys(r.cells).sort(function (a, b) { return Xlsx.columnIndex(a) - Xlsx.columnIndex(b); }).forEach(function (column) {
					var col = Xlsx.columnIndex(column);
					if (col < head.col) return;
					var name = parseName(r.cells[column]);
					var time = span(r.row, col);
					var cell = column + r.row;

					// The first row of a day: the titles of the dayparts.
					if (r.row === start.row) {
						if (time.to <= DAY_START) {
							warn(r.row, q(name.title) + ' (cel ' + cell + ', ' + h.formatTime(time.from) + '–' + h.formatTime(time.to) + ') staat in de titelregel van ' + start.name + ' maar valt voor de middag; niet als titel gebruikt.');
							return;
						}
						var theme = { title: name.title };
						if (name.label) theme.label = name.label;
						if (name.extra.length) theme.with = name.extra.join(', ');
						if (!day.themes.some(function (t) { return t.title === theme.title; })) day.themes.push(theme);
						themeSpans.push({ from: time.from, to: time.to, places: name.places });
						return;
					}

					if (INTERNAL.test(name.title)) {
						warn(r.row, q(name.title) + ' (cel ' + cell + ') lijkt voorbereiding en is weggelaten.');
						return;
					}
					if (time.to > 1440) {
						warn(r.row, q(name.title) + ' (cel ' + cell + ') loopt door na middernacht en is weggelaten; de tijdlijn stopt om 00:00.');
						return;
					}

					var place = name.places[0] || rowPlace[r.row];
					if (!place) {
						var cover = themeSpans.filter(function (s) { return s.from <= time.from && time.from < s.to && s.places.length; })[0];
						place = cover ? cover.places[0] : MAIN;
					}

					var item = { location: place, from: h.formatTime(time.from), to: h.formatTime(time.to), title: name.title };
					var extra = name.extra.slice();
					if (name.time !== null && name.time !== time.from) extra.unshift('Begint om ' + h.formatTime(name.time));
					if (extra.length) item.with = extra.join(', ');
					if (name.label) item.label = name.label;
					var fill = r.fills && r.fills[column];
					if (fill && SPECIAL_FILLS.indexOf(fill) >= 0 && time.to - time.from <= SPECIAL_MAX) item.highlight = true;
					item.cell = cell;
					item.row = r.row;
					day.items.push(item);
				});
			});

			// Two acts in one place at the same time can't both be drawn: keep the first.
			var byPlace = {};
			day.items.forEach(function (item) { (byPlace[item.location] = byPlace[item.location] || []).push(item); });
			var dropped = [];
			Object.keys(byPlace).forEach(function (place) {
				var list = byPlace[place].slice().sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : a.row - b.row; });
				var last = null;
				list.forEach(function (item) {
					if (last && item.from < last.to) {
						warn(item.row, q(item.title) + ' (cel ' + item.cell + ', ' + item.from + '–' + item.to + ') overlapt in ' + nameOf(place) + ' met ' + q(last.title) + ' (cel ' + last.cell + ') en is weggelaten.');
						dropped.push(item);
					} else {
						last = item;
					}
				});
			});
			day.items = day.items.filter(function (item) { return dropped.indexOf(item) < 0; });
			day.items.forEach(function (item) { used[item.location] = true; delete item.cell; delete item.row; });

			if (!day.items.length) warn(start.row, 'Op ' + start.name + ' staat geen act in het rooster.');
			acts += day.items.length;
			days.push(day);
		});

		days.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
		if (!acts) {
			errors.push({ sheet: sheetName, row: null, message: 'Er staan geen acts in het rooster. Staan de dagen (Donderdag, Vrijdag, …) links van de tijden?' });
			return { data: null, errors: errors, warnings: h.inReadingOrder(warnings), stats: null };
		}

		var locations = LOCATIONS.filter(function (l) { return used[l.id]; }).map(function (l) {
			var location = { id: l.id, name: l.name, kind: 'stage' };
			if (l.where) location.where = l.where;
			return location;
		});
		var data = { year: year, sample: false, dayparts: h.DAYPARTS, locations: locations, days: days };
		return { data: data, errors: errors, warnings: h.inReadingOrder(warnings), stats: { acts: acts, days: days.length, locations: locations.length }, sheet: sheetName };
	}

	var api = { find: find, fromBook: fromBook, carnivalThursday: carnivalThursday, parseName: parseName };
	if (node) module.exports = api;
	else root.WaeverstadGrid = api;
})(typeof window !== 'undefined' ? window : this);
