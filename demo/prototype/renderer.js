/*
 * Browser-side port of waeverstad-schedule/includes/class-renderer.php.
 *
 * The prototype page builds the timeline from an uploaded Excel file without a
 * server, so it needs the same HTML in JavaScript. The output must stay
 * byte-identical to the PHP renderer: `node demo/prototype/parity-test.mjs`
 * renders schedule.json with both and fails on any difference.
 */
(function (root) {
	'use strict';

	var DAY_NAMES = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
	var MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
	var MONTHS_SHORT = ['jan.', 'feb.', 'mrt.', 'apr.', 'mei', 'jun.', 'jul.', 'aug.', 'sep.', 'okt.', 'nov.', 'dec.'];

	// PHP's empty(): '', '0', 0, null, false and [] count as empty.
	function isEmpty(value) {
		return value === undefined || value === null || value === false || value === '' || value === '0' || value === 0 || (Array.isArray(value) && value.length === 0);
	}

	function e(text) {
		return String(text).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
		});
	}

	function num(value) {
		var text = (Math.round(value * 1e4) / 1e4).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
		return text === '-0' ? '0' : text;
	}

	function hours(time) {
		var parts = String(time).split(':');
		return (parseInt(parts[0], 10) || 0) + (parseInt(parts[1], 10) || 0) / 60;
	}

	function clock(time) {
		return time === '24:00' ? '00:00' : time;
	}

	// A calendar date: day of week, day of month, month and year, without time zone surprises.
	function date(text) {
		var p = String(text).split('-');
		var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
		return { w: d.getUTCDay(), j: d.getUTCDate(), n: d.getUTCMonth() + 1, Y: d.getUTCFullYear() };
	}

	function ucfirst(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
	function lcfirst(text) { return text.charAt(0).toLowerCase() + text.slice(1); }
	function pad2(n) { return (n < 10 ? '0' : '') + n; }

	function joinNames(names) {
		if (names.length < 2) return names.join('');
		var rest = names.slice(0, -1);
		return rest.join(', ') + ' en ' + names[names.length - 1];
	}

	function stableSort(list, compare) {
		return list.map(function (v, i) { return [v, i]; })
			.sort(function (a, b) { return compare(a[0], b[0]) || a[1] - b[1]; })
			.map(function (pair) { return pair[0]; });
	}

	function Renderer(data, options) {
		this.data = data;
		this.options = Object.assign({ title: 'Programma' }, options || {});
		var dayparts = data.dayparts || {};
		this.start = hours((dayparts.afternoon && dayparts.afternoon.from) || '13:00');
		this.end = hours((dayparts.evening && dayparts.evening.to) || '24:00');
		var self = this;
		(data.days || []).forEach(function (day) {
			(day.items || []).forEach(function (item) {
				if (item.from != null) self.start = Math.min(self.start, Math.floor(hours(item.from)));
				if (item.to != null) self.end = Math.max(self.end, Math.ceil(hours(item.to)));
			});
		});
		this.locations = {};
		this.locationOrder = [];
		(data.locations || []).forEach(function (location) {
			if (!(location.id in self.locations)) self.locationOrder.push(location.id);
			self.locations[location.id] = location;
		});
		this.currentDate = '';
	}

	Renderer.prototype.render = function () {
		var days = this.data.days || [];
		if (!days.length) return '';
		var html = '<div class="wvp" data-wvp data-start="' + num(this.start) + '" data-end="' + num(this.end) + '" data-year="' + e(this.data.year == null ? '' : this.data.year) + '" style="--hours:' + num(this.end - this.start) + '">';
		html += '<script>document.currentScript.parentNode.setAttribute("data-js","")</script>';
		html += this.header(days);
		html += this.dayTabs(days);
		html += this.minePanel();
		var self = this;
		days.forEach(function (day, index) { html += self.day(day, index === 0); });
		html += this.toolbar();
		html += this.footer();
		return html + '</div>';
	};

	Renderer.prototype.header = function (days) {
		var first = date(days[0].date);
		var last = date(days[days.length - 1].date);
		var period = first.j + ' t/m ' + last.j + ' ' + MONTHS_SHORT[last.n - 1] + ' ' + last.Y;
		var html = '<div class="wvp-header">';
		if (this.options.title !== '') html += '<h2 class="wvp-title">' + e(this.options.title) + '</h2>';
		html += '<p class="wvp-period"><span>' + e(period) + '</span>';
		if (!isEmpty(this.data.sample)) html += '<span class="wvp-sample">Voorbeeldprogramma</span>';
		return html + '</p></div>';
	};

	Renderer.prototype.dayTabs = function (days) {
		var html = '<div class="wvp-days" role="tablist" aria-label="Kies een dag">';
		days.forEach(function (day, index) {
			var d = date(day.date);
			var id = e(day.date);
			var dayName = DAY_NAMES[d.w];
			html += '<button type="button" role="tab" class="wvp-daytab" id="wvp-tab-' + id + '" data-date="' + id + '" aria-controls="wvp-day-' + id + '" aria-selected="' + (index === 0 ? 'true' : 'false') + '"' + (index === 0 ? '' : ' tabindex="-1"') + '>'
				+ '<span class="wvp-daytab-short" aria-hidden="true">' + e(dayName.slice(0, 2).toUpperCase()) + '</span>'
				+ '<span class="wvp-daytab-long" aria-hidden="true">' + e(dayName) + '</span>'
				+ '<span class="wvp-daytab-num" aria-hidden="true">' + e(d.j) + '</span>'
				+ '<span class="wvp-sr">' + e(dayName + ' ' + d.j + ' ' + MONTHS[d.n - 1]) + '</span>'
				+ '</button>';
		});
		return html + '</div>';
	};

	Renderer.prototype.day = function (day, active) {
		this.currentDate = day.date;
		var d = date(day.date);
		var id = e(day.date);
		var longDate = ucfirst(DAY_NAMES[d.w]) + ' ' + d.j + ' ' + MONTHS[d.n - 1];
		var self = this;

		var html = '<section class="wvp-day' + (active ? ' is-active' : '') + '" id="wvp-day-' + id + '" role="tabpanel" aria-labelledby="wvp-tab-' + id + '" data-date="' + id + '">';
		html += this.theme(day, longDate);

		var byLocation = {};
		(day.items || []).forEach(function (item) {
			(byLocation[item.location] = byLocation[item.location] || []).push(item);
		});

		var stages = [];
		var bars = [];
		var closed = [];
		this.locationOrder.forEach(function (locationId) {
			var location = self.locations[locationId];
			var items = byLocation[locationId] || [];
			if ((location.kind || '') === 'bar') {
				if (!items.length) closed.push(location.name); else bars.push([locationId, items]);
			} else if (items.length) {
				stages.push([locationId, items]);
			}
		});
		// Whatever starts first goes on top.
		stages = stableSort(stages, function (a, b) {
			return hours(a[1][0].from != null ? a[1][0].from : '24:00') - hours(b[1][0].from != null ? b[1][0].from : '24:00');
		});

		html += '<div class="wvp-timeline">';
		html += '<div class="wvp-scroller" tabindex="0" role="region" aria-label="' + e('Tijdlijn ' + lcfirst(longDate) + '. Veeg of scroll opzij voor de rest van de dag.') + '">';
		html += '<div class="wvp-canvas">';
		html += this.ruler();
		stages.forEach(function (pair) { html += self.stageRow(self.locations[pair[0]], pair[1]); });
		if (bars.length) {
			html += this.barsHeader();
			bars.forEach(function (pair) { html += self.barRow(self.locations[pair[0]], pair[1]); });
		}
		html += '<div class="wvp-now" hidden aria-hidden="true"><span class="wvp-now-tag">Nu <b></b></span></div>';
		html += '</div></div>';
		if (closed.length) html += '<p class="wvp-closed">' + e('Geen programma op ' + DAY_NAMES[d.w] + ': ' + joinNames(closed)) + '</p>';
		return html + '</div></section>';
	};

	Renderer.prototype.theme = function (day, longDate) {
		var themes = day.themes || [];
		var html = '<header class="wvp-theme">';
		var datePrefix = '<span class="wvp-theme-date">' + e(longDate + (themes.length ? ': ' : '')) + '</span>';
		if (!themes.length) {
			html += '<h3 class="wvp-theme-title">' + datePrefix + '</h3>';
		} else {
			var titles = [];
			var subtitles = [];
			themes.forEach(function (theme) {
				var title = e(theme.title);
				if (!isEmpty(theme.label)) title += ' <span class="wvp-age">' + e(theme.label) + '</span>';
				titles.push('<span class="wvp-theme-part">' + title + '</span>');
				var parts = theme.parts == null ? [] : (Array.isArray(theme.parts) ? theme.parts : [theme.parts]);
				parts = parts.map(String).filter(function (part) { return part !== ''; });
				if (parts.length) subtitles.push('Met ' + parts.map(function (part) { return '<b>' + e(part) + '</b>'; }).join(' en '));
				if (!isEmpty(theme.with)) subtitles.push(e(theme.with));
			});
			html += '<h3 class="wvp-theme-title">' + datePrefix + titles.join('<span class="wvp-amp" aria-hidden="true"> &amp; </span><span class="wvp-sr">, </span>') + '</h3>';
			if (subtitles.length) html += '<p class="wvp-theme-sub">' + subtitles.join(' · ') + '</p>';
		}
		return html + '</header>';
	};

	Renderer.prototype.ruler = function () {
		var first = Math.ceil(this.start);
		var last = Math.floor(this.end);
		var html = '<div class="wvp-ruler" aria-hidden="true"><span class="wvp-corner"></span><div class="wvp-ticks">';
		for (var hour = first; hour <= last; hour++) {
			var t = hour - this.start;
			html += '<span class="wvp-tick" style="--t:' + num(t) + '">' + pad2(hour % 24) + ':00</span>';
			if (hour < this.end) html += '<span class="wvp-tick wvp-tick--half" style="--t:' + num(t + 0.5) + '">' + pad2(hour % 24) + ':30</span>';
		}
		html += '</div></div>';
		html += '<div class="wvp-hourlines" aria-hidden="true">';
		for (var h = first; h <= last; h++) html += '<i style="--t:' + num(h - this.start) + '"></i>';
		return html + '</div>';
	};

	Renderer.prototype.stageRow = function (location, items) {
		var self = this;
		items = stableSort(items, function (a, b) { return hours(a.from) - hours(b.from); });
		var hasHighlight = items.some(function (item) { return !isEmpty(item.highlight); });

		var html = '<div class="wvp-row' + (hasHighlight ? ' wvp-row--flags' : '') + '" data-location="' + e(location.id) + '">';
		html += this.label(location);
		html += '<ol class="wvp-lane" style="--lanes:1">';

		var firstFrom = hours(items[0].from);
		if (firstFrom - this.start >= 1) {
			html += '<li class="wvp-gap" aria-hidden="true" style="--from:0;--dur:' + num(firstFrom - this.start) + '"><span>'
				+ e('Vanaf ' + items[0].from + ' · ' + items[0].title) + '</span></li>';
		}

		var alternate = 0;
		items.forEach(function (item) {
			var from = hours(item.from);
			var to = hours(item.to);
			var highlight = !isEmpty(item.highlight);
			var classes = 'wvp-slot';
			if (highlight) classes += ' wvp-slot--highlight';
			else if (alternate++ % 2) classes += ' wvp-slot--alt';
			if (!highlight && to - from <= 0.5) classes += ' wvp-slot--short';
			if (highlight && to - from >= 0.5) classes += ' wvp-slot--roomy';

			html += '<li class="' + classes + '" style="--from:' + num(from - self.start) + ';--dur:' + num(to - from) + '" data-id="' + e(self.slotKey(item, location.id)) + '" data-from="' + num(from) + '" data-to="' + num(to) + '">';
			html += '<div class="wvp-slot-inner">';
			if (highlight) {
				html += '<span class="wvp-flag">' + e(item.title) + '</span>';
				html += '<time class="wvp-time">' + e(item.from) + '</time>';
				html += '<span class="wvp-sr">' + e(item.title + (isEmpty(item.with) ? '' : ', ' + item.with)) + '</span>';
			} else {
				html += '<time class="wvp-time">' + e(item.from) + '<span class="wvp-time-end">–' + e(clock(item.to)) + '</span></time>';
				html += '<span class="wvp-name">' + e(item.title);
				if (!isEmpty(item.label)) html += ' <span class="wvp-age">' + e(item.label) + '</span>';
				html += '</span>';
				if (!isEmpty(item.with)) html += '<span class="wvp-with">' + e(item.with) + '</span>';
				html += self.star(item.title);
			}
			html += '</div></li>';
		});
		return html + '</ol></div>';
	};

	Renderer.prototype.barsHeader = function () {
		var self = this;
		var dayparts = this.data.dayparts || {};
		var html = '<div class="wvp-row wvp-row--divider"><h4 class="wvp-label wvp-label--divider">Horeca</h4><div class="wvp-dayparts" aria-hidden="true">';
		['afternoon', 'evening'].forEach(function (key) {
			if (!dayparts[key]) return;
			var from = hours(dayparts[key].from);
			var to = hours(dayparts[key].to);
			html += '<span style="--from:' + num(from - self.start) + ';--dur:' + num(to - from) + '"><b>' + e(dayparts[key].label) + '</b></span>';
		});
		return html + '</div></div>';
	};

	Renderer.prototype.barRow = function (location, items) {
		var self = this;
		var dayparts = this.data.dayparts || {};
		var lanes = { afternoon: 0, evening: 0 };
		var placed = [];

		// Several items in the same daypart get their own lane instead of invented times.
		items.forEach(function (item) {
			var daypart = item.daypart || 'evening';
			var lane, from, to;
			if (daypart === 'allday') {
				lane = Math.max(lanes.afternoon, lanes.evening);
				lanes.afternoon = lanes.evening = lane + 1;
				from = self.start;
				to = self.end;
			} else {
				lane = lanes[daypart] || 0;
				lanes[daypart] = lane + 1;
				from = hours((dayparts[daypart] && dayparts[daypart].from) || '19:00');
				to = hours((dayparts[daypart] && dayparts[daypart].to) || '24:00');
			}
			placed.push([item, daypart, lane, from, to]);
		});

		var laneCount = Math.max(1, Math.max.apply(null, Object.keys(lanes).map(function (k) { return lanes[k]; })));
		var html = '<div class="wvp-row wvp-row--bar" data-location="' + e(location.id) + '" style="--lanes:' + laneCount + '">';
		html += this.label(location);
		html += '<ol class="wvp-lane">';

		placed.forEach(function (p) {
			var item = p[0], daypart = p[1], lane = p[2], from = p[3], to = p[4];
			var daypartLabel = daypart === 'allday'
				? ((dayparts.afternoon && dayparts.afternoon.label) || 'Middag') + ' + ' + ((dayparts.evening && dayparts.evening.label) || 'avond').toLowerCase()
				: ((dayparts[daypart] && dayparts[daypart].label) || ucfirst(daypart));
			html += '<li class="wvp-slot wvp-slot--daypart' + (daypart === 'allday' ? ' wvp-slot--allday' : '') + '" style="--from:' + num(from - self.start) + ';--dur:' + num(to - from) + ';--lane:' + lane + '" data-id="' + e(self.slotKey(item, location.id)) + '" data-from="' + num(from) + '" data-to="' + num(to) + '">';
			html += '<div class="wvp-slot-inner">';
			html += '<span class="wvp-part">' + e(daypartLabel) + '</span>';
			html += '<span class="wvp-name">' + e(item.title) + '</span>';
			if (!isEmpty(item.with)) html += '<span class="wvp-with">' + e(item.with) + '</span>';
			html += self.star(item.title);
			html += '</div></li>';
		});
		return html + '</ol></div>';
	};

	Renderer.prototype.label = function (location) {
		var html = '<h4 class="wvp-label">' + e(location.name);
		if (!isEmpty(location.where)) html += '<small>' + e(location.where) + '</small>';
		return html + '</h4>';
	};

	Renderer.prototype.star = function (title) {
		return '<button type="button" class="wvp-star" aria-pressed="false" aria-label="' + e(title + ' bewaren in Mijn programma') + '">'
			+ '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z"/></svg>'
			+ '</button>';
	};

	Renderer.prototype.toolbar = function () {
		return '<div class="wvp-toolbar">'
			+ '<div class="wvp-filter" role="group" aria-label="Weergave">'
			+ '<button type="button" class="wvp-chip" data-filter="all" aria-pressed="true">Hele dag</button>'
			+ '<button type="button" class="wvp-chip" data-filter="mine" aria-pressed="false">Mijn programma <span class="wvp-count">0</span></button>'
			+ '</div>'
			+ '<button type="button" class="wvp-chip wvp-jump" hidden>Nu</button>'
			+ '</div>';
	};

	Renderer.prototype.minePanel = function () {
		return '<section class="wvp-mine" hidden aria-labelledby="wvp-mine-title">'
			+ '<h3 class="wvp-mine-title" id="wvp-mine-title">Mijn programma</h3>'
			+ '<div class="wvp-mine-list"></div>'
			+ '<p class="wvp-hint" role="status">Tik op het sterretje bij een act. Dan staat hij hier, ook als je de pagina later weer opent.</p>'
			+ '</section>';
	};

	Renderer.prototype.footer = function () {
		var html = '<footer class="wvp-footer">';
		if (!isEmpty(this.data.note)) html += '<p>' + e(this.data.note) + '</p>';
		return html + '<p class="wvp-nix">NIX18</p></footer>';
	};

	Renderer.prototype.slotKey = function (item, locationId) {
		var slug = String(item.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
		var when = item.from != null ? item.from : (item.daypart != null ? item.daypart : '');
		return [this.currentDate, locationId, when, slug].join('_');
	};

	var api = {
		render: function (data, options) { return new Renderer(data, options).render(); },
		hours: hours
	};

	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.WaeverstadRenderer = api;
})(typeof window !== 'undefined' ? window : this);
