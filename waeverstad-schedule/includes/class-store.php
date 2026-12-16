<?php
/**
 * Where uploaded programmes live: three options in the database, never in a
 * file, so a programme that isn't public yet can't be downloaded by URL.
 *
 * - live:     what visitors see. Without it, the plugin's own data/schedule.json.
 * - concept:  the last upload, only shown to editors ([waeverstad_schedule source="concept"]).
 * - previous: what was live before the last publish, so it can be put back.
 *
 * A record is ['data' => array, 'file' => string, 'user' => int, 'time' => int].
 * "previous" can also be ['bundled' => true]: the plugin's own file.
 */

namespace Waeverstad\Schedule;

final class Store
{
    /** Who may upload, publish and see a concept: editors and admins. */
    public const CAPABILITY = 'edit_pages';

    public const LIVE = 'waeverstad_schedule_live';
    public const CONCEPT = 'waeverstad_schedule_concept';
    public const PREVIOUS = 'waeverstad_schedule_previous';

    public static function get(string $which): ?array
    {
        $record = get_option($which, null);

        return is_array($record) && isset($record['data']) && is_array($record['data']) ? $record : null;
    }

    public static function hasPrevious(): bool
    {
        $previous = get_option(self::PREVIOUS, null);

        return is_array($previous) && (!empty($previous['bundled']) || self::get(self::PREVIOUS) !== null);
    }

    public static function saveConcept(array $data, string $file, int $user): void
    {
        // Not autoloaded: only needed on the programme page and in the admin.
        update_option(self::CONCEPT, ['data' => $data, 'file' => $file, 'user' => $user, 'time' => time()], false);
    }

    public static function discardConcept(): void
    {
        delete_option(self::CONCEPT);
    }

    /** The concept becomes live; what was live is kept as "previous". */
    public static function publish(): bool
    {
        $concept = self::get(self::CONCEPT);
        if ($concept === null) {
            return false;
        }
        update_option(self::PREVIOUS, self::get(self::LIVE) ?? ['bundled' => true], false);
        update_option(self::LIVE, $concept, false);
        delete_option(self::CONCEPT);

        return true;
    }

    /** Swaps live and previous, so a revert can itself be undone. */
    public static function revert(): bool
    {
        if (!self::hasPrevious()) {
            return false;
        }
        $previous = get_option(self::PREVIOUS);
        $current = self::get(self::LIVE) ?? ['bundled' => true];
        if (!empty($previous['bundled'])) {
            delete_option(self::LIVE);
        } else {
            update_option(self::LIVE, $previous, false);
        }
        update_option(self::PREVIOUS, $current, false);

        return true;
    }

    public static function deleteAll(): void
    {
        foreach ([self::LIVE, self::CONCEPT, self::PREVIOUS] as $option) {
            delete_option($option);
        }
    }
}
