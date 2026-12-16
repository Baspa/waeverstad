<?php
/**
 * Plugin Name:       Waeverstad Schedule
 * Description:       Het carnavalsprogramma van Waeverstad Feest! als tijdlijn voor telefoon en desktop. Upload het programma onder Programma in het menu en plaats de shortcode [waeverstad_schedule] op de programmapagina.
 * Version:           0.2.0
 * Requires at least: 6.0
 * Requires PHP:      8.0
 * Author:            Bas van Dinther
 * License:           GPL-2.0-or-later
 * Text Domain:       waeverstad-schedule
 */

defined('ABSPATH') || exit;

require_once __DIR__ . '/includes/class-renderer.php';
require_once __DIR__ . '/includes/class-validator.php';
require_once __DIR__ . '/includes/class-store.php';

use Waeverstad\Schedule\Admin;
use Waeverstad\Schedule\Renderer;
use Waeverstad\Schedule\Store;

const WAEVERSTAD_SCHEDULE_SHORTCODE = 'waeverstad_schedule';

if (is_admin()) {
    require_once __DIR__ . '/includes/class-admin.php';
    Admin::register(__FILE__);
}

/**
 * The plugin's own programme file, used until a programme is published from
 * the admin page. The path can be overridden with the
 * 'waeverstad_schedule_data_path' filter. Don't put a programme that isn't
 * public yet in a file: files in the plugin folder can be downloaded by URL.
 */
function waeverstad_schedule_data(): ?array
{
    $path = apply_filters('waeverstad_schedule_data_path', __DIR__ . '/data/schedule.json');
    if (!is_readable($path)) {
        return null;
    }
    $data = json_decode((string) file_get_contents($path), true);

    return is_array($data) ? $data : null;
}

add_action('wp_enqueue_scripts', function (): void {
    $url = plugin_dir_url(__FILE__) . 'assets/';
    $dir = __DIR__ . '/assets/';

    wp_register_style('waeverstad-schedule', $url . 'schedule.css', [], (string) filemtime($dir . 'schedule.css'));
    wp_register_script('waeverstad-schedule', $url . 'schedule.js', [], (string) filemtime($dir . 'schedule.js'), ['in_footer' => true, 'strategy' => 'defer']);

    // Print the stylesheet in <head> when the shortcode is on this page (Divi modules included).
    $post = get_post();
    if ($post instanceof WP_Post && str_contains((string) $post->post_content, '[' . WAEVERSTAD_SCHEDULE_SHORTCODE)) {
        wp_enqueue_style('waeverstad-schedule');
    }
});

/**
 * [waeverstad_schedule]                  the published programme
 * [waeverstad_schedule title=""]         without the plugin's own heading
 * [waeverstad_schedule source="concept"] the last upload, for editors only
 */
add_shortcode(WAEVERSTAD_SCHEDULE_SHORTCODE, function ($atts): string {
    $atts = shortcode_atts(['title' => 'Programma', 'source' => 'live'], (array) $atts, WAEVERSTAD_SCHEDULE_SHORTCODE);

    $prefix = '';
    if ($atts['source'] === 'concept') {
        // A concept can be a line-up that isn't public yet: never show it to visitors, never cache it.
        if (!current_user_can(Store::CAPABILITY)) {
            return waeverstad_schedule_unavailable('');
        }
        if (!defined('DONOTCACHEPAGE')) {
            define('DONOTCACHEPAGE', true);
        }
        $record = Store::get(Store::CONCEPT);
        if ($record === null) {
            return waeverstad_schedule_unavailable('Er is geen concept. Upload een programma onder Programma in het WordPress-menu.');
        }
        $data = $record['data'];
        $prefix = '<p class="wvp-concept-note"><strong>Concept</strong> · alleen zichtbaar voor ingelogde redacteuren. Publiceren gaat via Programma in het WordPress-menu.</p>';
    } else {
        $data = Store::get(Store::LIVE)['data'] ?? waeverstad_schedule_data();
        if ($data === null) {
            return waeverstad_schedule_unavailable('Er is nog geen programma gepubliceerd en het voorbeeldbestand van de plugin ontbreekt.');
        }
    }

    // A mistake in the data (e.g. an act without an end time) must never take the whole page down.
    try {
        $html = (new Renderer($data, ['title' => (string) $atts['title']]))->render();
    } catch (\Throwable $error) {
        error_log('Waeverstad Schedule: ' . $error->getMessage());

        // Keep server paths out of what editors see.
        $reason = (string) preg_replace(['~,?\s*called in .*$~s', '~(?:/[\w.-]+)+\.php(?::\d+)?~'], ['', '…'], $error->getMessage());

        return waeverstad_schedule_unavailable($reason . ' Vaak is dit een act zonder begin- of eindtijd, of een tijd die niet als 15:30 is geschreven.');
    }

    wp_enqueue_style('waeverstad-schedule');
    wp_enqueue_script('waeverstad-schedule');

    return $prefix . $html;
});

/**
 * What to show when the schedule can't be rendered: a calm line for visitors,
 * the actual reason for people who can edit the site.
 */
function waeverstad_schedule_unavailable(string $reason): string
{
    if ($reason !== '' && current_user_can('edit_posts')) {
        return '<p><strong>Het programma kon niet worden getoond.</strong> ' . esc_html($reason)
            . '</p><p><small>Alleen zichtbaar voor ingelogde redacteuren.</small></p>';
    }

    return '<p>Het programma is op dit moment niet beschikbaar. Probeer het straks opnieuw.</p>';
}
