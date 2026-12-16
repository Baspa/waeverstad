<?php
/**
 * Checks an uploaded programme and rebuilds it from known fields only.
 *
 * The admin page reads the Excel file in the browser (assets/import/) and
 * posts the result as JSON. That JSON is input like any other: this class
 * accepts only the documented shape (see the README), with limits on sizes
 * and lengths, so the renderer always gets data it can draw. Text is kept as
 * typed (the renderer escapes all output); control characters are removed.
 *
 * Free of WordPress dependencies, like the renderer, so it can be tested on
 * the command line.
 */

namespace Waeverstad\Schedule;

final class Validator
{
    public const DAYPARTS = [
        'afternoon' => ['label' => 'Middag', 'from' => '13:00', 'to' => '19:00'],
        'evening' => ['label' => 'Avond', 'from' => '19:00', 'to' => '24:00'],
    ];

    private const MAX_LOCATIONS = 30;
    private const MAX_DAYS = 14;
    private const MAX_THEMES = 4;
    private const MAX_PARTS = 8;
    private const MAX_ITEMS_PER_DAY = 400;

    /** @var string[] */
    private array $errors = [];

    /**
     * @return array{data: ?array, errors: string[]} Dutch messages for editors.
     */
    public static function clean(mixed $input): array
    {
        $validator = new self();
        $data = $validator->schedule($input);

        return ['data' => $validator->errors === [] ? $data : null, 'errors' => array_slice($validator->errors, 0, 30)];
    }

    /** Number of acts in clean data. */
    public static function countItems(array $data): int
    {
        return array_sum(array_map(fn (array $day): int => count($day['items']), $data['days']));
    }

    private function fail(string $message): void
    {
        $this->errors[] = $message;
    }

    private function schedule(mixed $input): ?array
    {
        if (!is_array($input)) {
            $this->fail('Het programma is leeg of geen geldig bestand.');

            return null;
        }

        $locations = $this->locations($input['locations'] ?? null);
        $days = $this->days($input['days'] ?? null, $locations);
        if ($locations === null || $days === null) {
            return null;
        }

        $year = (int) substr($days[0]['date'], 0, 4);
        if (isset($input['year']) && (!is_int($input['year']) || $input['year'] !== $year)) {
            $this->fail('Het jaartal past niet bij de datums.');
        }

        return [
            'year' => $year,
            'sample' => false,
            'dayparts' => self::DAYPARTS,
            'locations' => array_values($locations),
            'days' => $days,
        ];
    }

    /** @return array<string, array>|null keyed by id */
    private function locations(mixed $input): ?array
    {
        if (!is_array($input) || !self::isList($input) || $input === []) {
            $this->fail('Er staan geen locaties in.');

            return null;
        }
        if (count($input) > self::MAX_LOCATIONS) {
            $this->fail('Er staan meer dan ' . self::MAX_LOCATIONS . ' locaties in.');

            return null;
        }

        $out = [];
        foreach ($input as $n => $location) {
            $label = 'Locatie ' . ($n + 1);
            if (!is_array($location)) {
                $this->fail($label . ' is ongeldig.');
                continue;
            }
            $id = $location['id'] ?? null;
            if (!is_string($id) || !preg_match('/^[a-z0-9][a-z0-9-]{0,39}$/', $id)) {
                $this->fail($label . ' heeft geen geldige id.');
                continue;
            }
            if (isset($out[$id])) {
                $this->fail($label . ': de id ‘' . $id . '’ komt twee keer voor.');
                continue;
            }
            $name = $this->text($location['name'] ?? null, 80, $label . ', naam', true);
            $kind = $location['kind'] ?? null;
            if (!in_array($kind, ['stage', 'bar'], true)) {
                $this->fail($label . ': soort moet podium of horeca zijn.');
                continue;
            }
            if ($name === null) {
                continue;
            }
            $clean = ['id' => $id, 'name' => $name, 'kind' => $kind];
            $where = $this->text($location['where'] ?? null, 120, $label . ', waar');
            if ($where !== null) {
                $clean['where'] = $where;
            }
            $out[$id] = $clean;
        }

        return $out;
    }

    private function days(mixed $input, ?array $locations): ?array
    {
        if (!is_array($input) || !self::isList($input) || $input === []) {
            $this->fail('Er staan geen dagen in.');

            return null;
        }
        if (count($input) > self::MAX_DAYS) {
            $this->fail('Er staan meer dan ' . self::MAX_DAYS . ' dagen in.');

            return null;
        }

        $out = [];
        foreach ($input as $n => $day) {
            if (!is_array($day)) {
                $this->fail('Dag ' . ($n + 1) . ' is ongeldig.');
                continue;
            }
            $date = $day['date'] ?? null;
            if (!is_string($date) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1]) || (int) $m[1] < 2000 || (int) $m[1] > 2100) {
                $this->fail('Dag ' . ($n + 1) . ' heeft geen geldige datum.');
                continue;
            }
            if (isset($out[$date])) {
                $this->fail('De datum ' . $date . ' komt twee keer voor.');
                continue;
            }
            $out[$date] = [
                'date' => $date,
                'themes' => $this->themes($day['themes'] ?? [], $date),
                'items' => $locations === null ? [] : $this->items($day['items'] ?? [], $date, $locations),
            ];
        }
        if ($out === []) {
            return null;
        }
        ksort($out);

        return array_values($out);
    }

    private function themes(mixed $input, string $date): array
    {
        if (!is_array($input) || !self::isList($input) || count($input) > self::MAX_THEMES) {
            $this->fail($date . ': de titels van de dag zijn ongeldig.');

            return [];
        }

        $out = [];
        foreach ($input as $theme) {
            $title = is_array($theme) ? $this->text($theme['title'] ?? null, 120, $date . ', titel', true) : null;
            if ($title === null) {
                if (!is_array($theme)) {
                    $this->fail($date . ': een titel van de dag is ongeldig.');
                }
                continue;
            }
            $clean = ['title' => $title];
            foreach (['label' => 20, 'with' => 200] as $key => $max) {
                $value = $this->text($theme[$key] ?? null, $max, $date . ', ' . $title);
                if ($value !== null) {
                    $clean[$key] = $value;
                }
            }
            $parts = $theme['parts'] ?? [];
            if (!is_array($parts) || !self::isList($parts) || count($parts) > self::MAX_PARTS) {
                $this->fail($date . ', ' . $title . ': de onderdelen zijn ongeldig.');
            } else {
                $parts = array_values(array_filter(array_map(fn ($part) => $this->text($part, 80, $date . ', onderdeel'), $parts), fn ($part) => $part !== null));
                if ($parts !== []) {
                    $clean['parts'] = $parts;
                }
            }
            $out[] = $clean;
        }

        return $out;
    }

    private function items(mixed $input, string $date, array $locations): array
    {
        if (!is_array($input) || !self::isList($input) || count($input) > self::MAX_ITEMS_PER_DAY) {
            $this->fail($date . ': het programma van deze dag is ongeldig.');

            return [];
        }

        $out = [];
        foreach ($input as $n => $item) {
            $label = $date . ', act ' . ($n + 1);
            if (!is_array($item)) {
                $this->fail($label . ' is ongeldig.');
                continue;
            }
            $title = $this->text($item['title'] ?? null, 150, $label . ', naam', true);
            $location = $locations[$item['location'] ?? ''] ?? null;
            if ($title === null) {
                continue;
            }
            $label = $date . ', ‘' . $title . '’';
            if ($location === null) {
                $this->fail($label . ': onbekende locatie.');
                continue;
            }

            $clean = ['location' => $location['id']];
            if ($location['kind'] === 'bar') {
                $daypart = $item['daypart'] ?? null;
                if (!in_array($daypart, ['afternoon', 'evening', 'allday'], true) || isset($item['from']) || isset($item['to'])) {
                    $this->fail($label . ': horeca heeft een dagdeel (middag, avond of hele dag) en geen tijden.');
                    continue;
                }
                $clean['daypart'] = $daypart;
            } else {
                $from = self::minutes($item['from'] ?? null);
                $to = self::minutes($item['to'] ?? null);
                if ($from === null || $to === null || $to <= $from || isset($item['daypart'])) {
                    $this->fail($label . ': een podium heeft een begin- en eindtijd (zoals 19:30 en 20:00), en het einde ligt na het begin.');
                    continue;
                }
                $clean['from'] = $item['from'];
                $clean['to'] = $item['to'];
            }
            $clean['title'] = $title;
            foreach (['with' => 300, 'label' => 20] as $key => $max) {
                $value = $this->text($item[$key] ?? null, $max, $label);
                if ($value !== null) {
                    $clean[$key] = $value;
                }
            }
            if (($item['highlight'] ?? false) === true) {
                if ($location['kind'] !== 'stage') {
                    $this->fail($label . ': een rode vlag kan alleen op een podium.');
                    continue;
                }
                $clean['highlight'] = true;
            }
            $out[] = $clean;
        }

        return $out;
    }

    /** array_is_list() without needing PHP 8.1. */
    private static function isList(array $value): bool
    {
        return $value === [] || array_keys($value) === range(0, count($value) - 1);
    }

    /** "19:30" -> 1170; "24:00" is allowed as the end of the day. */
    private static function minutes(mixed $value): ?int
    {
        if (!is_string($value) || !preg_match('/^([01]\d|2[0-4]):([0-5]\d)$/', $value, $m)) {
            return null;
        }
        $minutes = (int) $m[1] * 60 + (int) $m[2];

        return $minutes <= 1440 ? $minutes : null;
    }

    /**
     * A single line of text: valid UTF-8, no control characters, trimmed, at
     * most $max characters. Empty gives null (an error when $required).
     */
    private function text(mixed $value, int $max, string $label, bool $required = false): ?string
    {
        if ($value === null || $value === '') {
            if ($required) {
                $this->fail($label . ' ontbreekt.');
            }

            return null;
        }
        if (!is_string($value) && !is_int($value) && !is_float($value)) {
            $this->fail($label . ' is geen tekst.');

            return null;
        }
        $text = (string) $value;
        if (!mb_check_encoding($text, 'UTF-8')) {
            $this->fail($label . ' bevat ongeldige tekens.');

            return null;
        }
        $text = trim((string) preg_replace(['/[\x00-\x1F\x7F\x{2028}\x{2029}]+/u', '/\s+/u'], ' ', $text));
        if ($text === '') {
            if ($required) {
                $this->fail($label . ' ontbreekt.');
            }

            return null;
        }
        if (mb_strlen($text) > $max) {
            $this->fail($label . ' is te lang (meer dan ' . $max . ' tekens).');

            return null;
        }

        return $text;
    }
}
