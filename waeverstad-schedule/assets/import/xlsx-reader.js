/*
 * Minimal .xlsx reader for the prototype: unzips in the browser
 * (DecompressionStream) and reads cell values with DOMParser. No library and
 * nothing leaves the visitor's computer.
 *
 *   WaeverstadXlsx.read(arrayBuffer) -> Promise<{ [sheetName]: [{ row, cells: { A: value, ... } }] }>
 *   WaeverstadXlsx.readBook(arrayBuffer) -> Promise<{ names: [sheetName, ...], sheets: { [sheetName]: {
 *       rows: [{ row, cells: { A: value }, fills: { A: 'FFC000' } }],
 *       merges: [{ top, left, bottom, right }]   // row numbers and 1-based column numbers
 *   } } }>
 *
 * Values are strings, numbers (dates and times as Excel serials) or booleans.
 * Fills are the solid background colours as RRGGBB, only when given as RGB.
 * Throws an Error with a Dutch message that can be shown as is.
 */
(function (root) {
	'use strict';

	var MAX_FILE = 10 * 1024 * 1024;   // the upload itself
	var MAX_PART = 40 * 1024 * 1024;   // one unpacked part, against zip bombs

	function fail(message) { throw new Error(message); }

	function u16(view, at) { return view.getUint16(at, true); }
	function u32(view, at) { return view.getUint32(at, true); }

	// Central directory of the zip: name -> { method, offset, size, packed }.
	function listEntries(buffer) {
		var view = new DataView(buffer);
		var eocd = -1;
		for (var i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 65535); i--) {
			if (u32(view, i) === 0x06054b50) { eocd = i; break; }
		}
		if (eocd < 0) fail('Dit is geen Excel-werkmap (.xlsx). Sla het bestand in Excel op als "Excel-werkmap (.xlsx)" en probeer het opnieuw.');

		var count = u16(view, eocd + 10);
		var at = u32(view, eocd + 16);
		var entries = {};
		for (var n = 0; n < count; n++) {
			if (at + 46 > buffer.byteLength || u32(view, at) !== 0x02014b50) fail('Het bestand is beschadigd en kan niet worden gelezen.');
			var flags = u16(view, at + 8);
			var nameLength = u16(view, at + 28);
			var name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
			if (flags & 1) fail('Het bestand is beveiligd met een wachtwoord. Haal de beveiliging eraf en probeer het opnieuw.');
			entries[name] = {
				method: u16(view, at + 10),
				packed: u32(view, at + 20),
				size: u32(view, at + 24),
				offset: u32(view, at + 42)
			};
			at += 46 + nameLength + u16(view, at + 30) + u16(view, at + 32);
		}
		return entries;
	}

	async function inflate(bytes) {
		if (typeof DecompressionStream === 'undefined') fail('Deze browser kan het bestand niet uitpakken. Gebruik een recente versie van Chrome, Edge, Firefox of Safari.');
		var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		var reader = stream.getReader();
		var chunks = [];
		var total = 0;
		for (;;) {
			var step = await reader.read();
			if (step.done) break;
			total += step.value.length;
			if (total > MAX_PART) { reader.cancel(); fail('Het bestand is te groot om in te lezen.'); }
			chunks.push(step.value);
		}
		var out = new Uint8Array(total);
		var pos = 0;
		chunks.forEach(function (chunk) { out.set(chunk, pos); pos += chunk.length; });
		return out;
	}

	async function readText(buffer, entries, name) {
		var entry = entries[name];
		if (!entry) return null;
		if (entry.size > MAX_PART) fail('Het bestand is te groot om in te lezen.');
		var view = new DataView(buffer);
		if (u32(view, entry.offset) !== 0x04034b50) fail('Het bestand is beschadigd en kan niet worden gelezen.');
		var start = entry.offset + 30 + u16(view, entry.offset + 26) + u16(view, entry.offset + 28);
		var bytes = new Uint8Array(buffer, start, entry.packed);
		var data;
		if (entry.method === 0) data = bytes;
		else if (entry.method === 8) data = await inflate(bytes);
		else fail('Dit bestand gebruikt een compressie die niet wordt ondersteund. Sla het opnieuw op als .xlsx.');
		return new TextDecoder().decode(data);
	}

	function xml(text) {
		var doc = new DOMParser().parseFromString(text, 'application/xml');
		if (doc.getElementsByTagName('parsererror').length) fail('Het bestand is beschadigd en kan niet worden gelezen.');
		return doc;
	}

	function all(node, tag) { return [].slice.call(node.getElementsByTagNameNS('*', tag)); }

	// Text of a shared or inline string, including rich-text runs, without phonetic guides.
	function stringText(node) {
		return all(node, 't').filter(function (t) {
			for (var p = t.parentNode; p && p !== node; p = p.parentNode) if (p.localName === 'rPh') return false;
			return true;
		}).map(function (t) { return t.textContent; }).join('');
	}

	function columnIndex(letters) {
		var n = 0;
		for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
		return n;
	}

	function columnName(index) {
		var name = '';
		for (; index > 0; index = Math.floor((index - 1) / 26)) name = String.fromCharCode(65 + (index - 1) % 26) + name;
		return name;
	}

	function cellRef(ref) {
		var m = /^([A-Z]+)([0-9]+)$/.exec(ref || '');
		return m ? { col: columnIndex(m[1]), row: +m[2] } : null;
	}

	// Background colour per cell style (index into cellXfs), as RRGGBB or null.
	function styleFills(stylesXml) {
		if (!stylesXml) return [];
		var doc = xml(stylesXml);
		var fills = all(doc, 'fill').map(function (fill) {
			var pattern = all(fill, 'patternFill')[0];
			if (!pattern || (pattern.getAttribute('patternType') || 'none') === 'none') return null;
			var fg = all(pattern, 'fgColor')[0];
			var rgb = fg && fg.getAttribute('rgb');
			return rgb && /^[0-9A-Fa-f]{6,8}$/.test(rgb) ? rgb.slice(-6).toUpperCase() : null;
		});
		var xfs = all(doc, 'cellXfs')[0];
		if (!xfs) return [];
		return [].slice.call(xfs.childNodes).filter(function (n) { return n.localName === 'xf'; }).map(function (xf) {
			return fills[+(xf.getAttribute('fillId') || 0)] || null;
		});
	}

	function resolveTarget(target) {
		if (target.charAt(0) === '/') return target.slice(1);
		var parts = ('xl/' + target).split('/');
		var out = [];
		parts.forEach(function (part) { if (part === '..') out.pop(); else if (part !== '.') out.push(part); });
		return out.join('/');
	}

	async function readBook(buffer) {
		if (!buffer || buffer.byteLength === 0) fail('Het bestand is leeg.');
		if (buffer.byteLength > MAX_FILE) fail('Het bestand is groter dan 10 MB. Is dit wel het programma?');
		var head = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength));
		if (head[0] === 0xd0 && head[1] === 0xcf) fail('Dit is een oud Excel-bestand (.xls). Sla het in Excel op als "Excel-werkmap (.xlsx)" en probeer het opnieuw.');
		if (head[0] !== 0x50 || head[1] !== 0x4b) fail('Dit is geen Excel-werkmap (.xlsx). Sla het bestand in Excel op als "Excel-werkmap (.xlsx)" en probeer het opnieuw.');

		var entries = listEntries(buffer);
		var workbookXml = await readText(buffer, entries, 'xl/workbook.xml');
		var relsXml = await readText(buffer, entries, 'xl/_rels/workbook.xml.rels');
		if (!workbookXml || !relsXml) fail('Dit is geen Excel-werkmap (.xlsx). Komt het uit Numbers of Google Sheets? Exporteer het dan als .xlsx.');

		var targets = {};
		all(xml(relsXml), 'Relationship').forEach(function (rel) { targets[rel.getAttribute('Id')] = resolveTarget(rel.getAttribute('Target')); });

		var shared = [];
		var sharedXml = await readText(buffer, entries, 'xl/sharedStrings.xml');
		if (sharedXml) shared = all(xml(sharedXml), 'si').map(stringText);

		var fillOfStyle = styleFills(await readText(buffer, entries, 'xl/styles.xml'));

		var names = [];
		var sheets = {};
		for (var sheet of all(xml(workbookXml), 'sheet')) {
			var relId = sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || sheet.getAttribute('r:id');
			var path = targets[relId];
			var sheetXml = path ? await readText(buffer, entries, path) : null;
			if (!sheetXml) continue;
			var rows = [];
			var sheetDoc = xml(sheetXml);
			all(sheetDoc, 'row').forEach(function (rowNode) {
				var cells = {};
				var fills = {};
				var any = false;
				var next = 1; // some writers leave out the cell reference; then cells follow each other
				all(rowNode, 'c').forEach(function (c) {
					var ref = c.getAttribute('r') || '';
					var column = ref.replace(/[0-9]+$/, '');
					if (column) next = columnIndex(column) + 1;
					else column = columnName(next++);
					var type = c.getAttribute('t') || 'n';
					var v = all(c, 'v')[0];
					var value = null;
					if (type === 's') value = v ? shared[+v.textContent] : null;
					else if (type === 'inlineStr') value = stringText(c);
					else if (type === 'b') value = v ? v.textContent === '1' : null;
					else if (type === 'str' || type === 'e' || type === 'd') value = v ? v.textContent : null;
					else value = v && v.textContent !== '' ? Number(v.textContent) : null;
					if (typeof value === 'string') value = value.replace(/ /g, ' ').trim();
					if (value !== null && value !== '' && column) {
						cells[column] = value;
						any = true;
						var fill = fillOfStyle[+(c.getAttribute('s') || 0)];
						if (fill) fills[column] = fill;
					}
				});
				if (any) rows.push({ row: +rowNode.getAttribute('r') || rows.length + 1, cells: cells, fills: fills });
			});
			var merges = [];
			all(sheetDoc, 'mergeCell').forEach(function (node) {
				var ends = (node.getAttribute('ref') || '').split(':').map(cellRef);
				if (ends.length === 2 && ends[0] && ends[1]) merges.push({ top: ends[0].row, left: ends[0].col, bottom: ends[1].row, right: ends[1].col });
			});
			var name = sheet.getAttribute('name');
			names.push(name);
			sheets[name] = { rows: rows, merges: merges };
		}
		return { names: names, sheets: sheets };
	}

	async function read(buffer) {
		var book = await readBook(buffer);
		var out = {};
		book.names.forEach(function (name) { out[name] = book.sheets[name].rows; });
		return out;
	}

	var api = { read: read, readBook: readBook, columnIndex: columnIndex, columnName: columnName };
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.WaeverstadXlsx = api;
})(typeof window !== 'undefined' ? window : this);
