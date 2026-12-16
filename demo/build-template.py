"""Builds the example Excel file (the programme template) from schedule.json.

    python3 demo/build-template.py
    python3 demo/build-template.py --source other.json --target other.xlsx

Output: demo/assets/waeverstad-programma-voorbeeld.xlsx, which demo/build.php
copies to docs/assets/ for the prototype page. Needs openpyxl
(python3 -m pip install openpyxl).

With --source/--target it fills the same template from another programme,
e.g. a line-up that is not public yet. Keep such files outside this repo.

The sheets and column names are the contract with
waeverstad-schedule/assets/import/import.js:
Dagen, Locaties and Programma. Change them together.
"""

import argparse
import json
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'waeverstad-schedule' / 'data' / 'schedule.json'
TARGET = ROOT / 'demo' / 'assets' / 'waeverstad-programma-voorbeeld.xlsx'

WEEKDAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag']
DAYPART_WORDS = {'afternoon': 'middag', 'evening': 'avond', 'allday': 'hele dag'}

GREEN_DARK = '124A2F'
YELLOW_LIGHT = 'FFEC96'
HEADER_FONT = Font(name='Calibri', bold=True, color='FFFFFF')
HEADER_FILL = PatternFill('solid', fgColor=GREEN_DARK)
TIME_FORMAT = '[hh]:mm'


def minutes(text):
    hours, mins = (int(part) for part in text.split(':'))
    return hours * 60 + mins


def as_excel_time(text):
    """'19:30' -> fraction of a day; '24:00' -> 1.0, shown as 24:00 with [hh]:mm."""
    return minutes(text) / 1440


def table(sheet, headers, widths):
    sheet.append(headers)
    for cell in sheet[1]:
        cell.font = HEADER_FONT
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(vertical='center')
    sheet.row_dimensions[1].height = 22
    sheet.freeze_panes = 'A2'
    for column, width in zip('ABCDEFGHIJ', widths):
        sheet.column_dimensions[column].width = width


def dropdown(sheet, cells, source, prompt):
    rule = DataValidation(type='list', formula1=source, allow_blank=True, errorStyle='warning',
                          showErrorMessage=True, error=prompt, errorTitle='Controleer dit veld')
    rule.add(cells)
    sheet.add_data_validation(rule)


def main(source=SOURCE, target=TARGET):
    data = json.loads(source.read_text(encoding='utf-8'))
    is_example = source == SOURCE
    locations = {location['id']: location for location in data['locations']}
    book = Workbook()

    # Uitleg
    intro = book.active
    intro.title = 'Uitleg'
    intro.column_dimensions['A'].width = 110
    lines = [
        ('Programma Waeverstad Feest!: invulbestand', Font(bold=True, size=16, color=GREEN_DARK)),
        ('Voorbeeld gevuld met het programma van 2026. Maandag staat er al in de nieuwe vorm: één titel met onderdelen.'
         if is_example else f"Programma {data['year']}.", Font(italic=True)),
        ('', None),
        ('Zo werkt het', Font(bold=True, size=13, color=GREEN_DARK)),
        ('1. Vul de tabbladen Programma, Dagen en Locaties in. Laat de kopregels en de namen van de tabbladen staan.', None),
        ('2. Upload het bestand op de programmapagina. Je ziet meteen de tijdlijn, of een lijst met wat er nog niet klopt (met tabblad en rijnummer).', None),
        ('3. Alleen wat bezoekers mogen zien: geen prijzen, contactgegevens of interne notities in dit bestand.', None),
        ('', None),
        ('Programma: één rij per act', Font(bold=True, size=13, color=GREEN_DARK)),
        ('Dag: voluit, zoals maandag. De dag moet ook in het tabblad Dagen staan.', None),
        ('Locatie: precies zoals in het tabblad Locaties (kies uit de lijst).', None),
        ('Van en Tot: tijden zoals 19:30. Gebruik 00:00 als een act om middernacht stopt.', None),
        ('Horeca heeft geen tijden: zet bij Van middag, avond of hele dag en laat Tot leeg.', None),
        ('Met: een extra regel onder de naam, zoals "Met de CCC-band". Label: bijvoorbeeld 18+.', None),
        ('Bijzonder: ja voor een speciaal moment met een rode vlag, zoals Eerste vat aanslaan. Alleen op een podium.', None),
        ('Acts op hetzelfde podium mogen niet overlappen.', None),
        ('', None),
        ('Dagen: de titel van elke dag', Font(bold=True, size=13, color=GREEN_DARK)),
        ('Dag en Datum: bijvoorbeeld donderdag en 4-2-2027. De datum moet bij de dag passen.', None),
        ('Titel: de naam van de dag, zoals Uit je heilige losbol.', None),
        ('Onderdelen: wat onder die titel valt, zoals Rondje Waeverstad. Meerdere onderdelen scheid je met een komma.', None),
        ('Heeft een dag toch twee titels? Zet dan twee rijen met dezelfde dag onder elkaar.', None),
        ('Ondertitel en Label (zoals 18+) zijn niet verplicht.', None),
        ('', None),
        ('Locaties', Font(bold=True, size=13, color=GREEN_DARK)),
        ('Soort is podium (met tijden) of horeca (middag/avond). Waar is een korte plekomschrijving en niet verplicht.', None),
    ]
    for row, (line, font) in enumerate(lines, start=1):
        cell = intro.cell(row=row, column=1, value=line)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
        if font:
            cell.font = font

    # Programma
    programme = book.create_sheet('Programma')
    table(programme, ['Dag', 'Locatie', 'Van (of dagdeel)', 'Tot', 'Naam', 'Met', 'Label', 'Bijzonder'], [13, 18, 17, 9, 38, 44, 8, 11])
    for day in data['days']:
        weekday = WEEKDAYS[date.fromisoformat(day['date']).weekday()]
        stages = [item for item in day['items'] if locations[item['location']]['kind'] == 'stage']
        bars = [item for item in day['items'] if locations[item['location']]['kind'] == 'bar']
        order = [location['id'] for location in data['locations']]
        stages.sort(key=lambda item: (order.index(item['location']), minutes(item['from'])))
        for item in stages + bars:
            if 'daypart' in item:
                start, end = DAYPART_WORDS[item['daypart']], None
            else:
                start, end = as_excel_time(item['from']), as_excel_time(item['to'])
            programme.append([
                weekday,
                locations[item['location']]['name'],
                start,
                end,
                item['title'],
                item.get('with'),
                item.get('label'),
                'ja' if item.get('highlight') else None,
            ])
    for row in programme.iter_rows(min_row=2, min_col=3, max_col=4):
        for cell in row:
            if isinstance(cell.value, float):
                cell.number_format = TIME_FORMAT
    last = programme.max_row + 200
    dropdown(programme, f'A2:A{last}', '"donderdag,vrijdag,zaterdag,zondag,maandag,dinsdag"', 'Schrijf de dag voluit, zoals maandag.')
    dropdown(programme, f'B2:B{last}', '=Locaties!$A$2:$A$40', 'Kies een locatie uit het tabblad Locaties.')
    dropdown(programme, f'H2:H{last}', '"ja"', 'Zet ja voor een rode vlag, of laat het leeg.')
    programme.auto_filter.ref = f'A1:H{programme.max_row}'

    # Dagen
    days = book.create_sheet('Dagen')
    table(days, ['Dag', 'Datum', 'Titel', 'Onderdelen', 'Ondertitel', 'Label'], [13, 13, 34, 30, 40, 8])
    for day in data['days']:
        when = date.fromisoformat(day['date'])
        for theme in day.get('themes') or [{}]:
            days.append([
                WEEKDAYS[when.weekday()],
                when,
                theme.get('title'),
                ', '.join(theme.get('parts', [])) or None,
                theme.get('with'),
                theme.get('label'),
            ])
    for row in days.iter_rows(min_row=2, min_col=2, max_col=2):
        for cell in row:
            cell.number_format = 'd-m-yyyy'
    dropdown(days, 'A2:A60', '"donderdag,vrijdag,zaterdag,zondag,maandag,dinsdag"', 'Schrijf de dag voluit, zoals maandag.')

    # Locaties
    places = book.create_sheet('Locaties')
    table(places, ['Naam', 'Soort', 'Waar'], [20, 10, 30])
    for location in data['locations']:
        places.append([location['name'], 'podium' if location['kind'] == 'stage' else 'horeca', location.get('where')])
    dropdown(places, 'B2:B40', '"podium,horeca"', 'Kies podium of horeca.')

    for sheet in (programme, days, places):
        sheet.sheet_properties.tabColor = YELLOW_LIGHT
    book.properties.creator = 'Waeverstad Feest!'
    book.properties.title = 'Programma Waeverstad Feest! (voorbeeld)' if is_example else f"Programma Waeverstad Feest! {data['year']}"
    book.save(target)
    print(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--source', type=Path, default=SOURCE, help='programme JSON (default: the plugin sample)')
    parser.add_argument('--target', type=Path, default=TARGET, help='Excel file to write')
    args = parser.parse_args()
    main(args.source.resolve(), args.target.resolve())
