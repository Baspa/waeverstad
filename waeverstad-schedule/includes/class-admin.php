<?php
/**
 * The "Programma" page in WP-admin: upload the Excel file, check it, keep it
 * as a concept, publish it, or put the previous version back.
 *
 * The Excel file is read in the browser (assets/import/, the same code as the
 * public prototype) and only the resulting JSON is posted; the server checks
 * that again with Validator before storing anything. Editors and admins only.
 */

namespace Waeverstad\Schedule;

final class Admin
{
    private const CAPABILITY = Store::CAPABILITY;
    private const SLUG = 'waeverstad-schedule';
    private const MAX_JSON_BYTES = 2 * 1024 * 1024;

    private static string $pluginFile = '';

    public static function register(string $pluginFile): void
    {
        self::$pluginFile = $pluginFile;
        add_action('admin_menu', [self::class, 'menu']);
        foreach (['upload', 'publish', 'discard', 'revert'] as $action) {
            add_action('admin_post_waeverstad_schedule_' . $action, [self::class, $action]);
        }
    }

    public static function menu(): void
    {
        $hook = add_menu_page('Programma', 'Programma', self::CAPABILITY, self::SLUG, [self::class, 'page'], 'dashicons-calendar-alt', 21);
        add_action('admin_enqueue_scripts', function (string $current) use ($hook): void {
            if ($current === $hook) {
                self::assets();
            }
        });
    }

    private static function assets(): void
    {
        $url = plugin_dir_url(self::$pluginFile) . 'assets/';
        $dir = dirname(self::$pluginFile) . '/assets/';
        $version = fn (string $file): string => (string) filemtime($dir . $file);
        $footer = ['in_footer' => true];

        wp_enqueue_style('waeverstad-schedule-admin', $url . 'admin.css', [], $version('admin.css'));
        wp_enqueue_script('waeverstad-xlsx', $url . 'import/xlsx-reader.js', [], $version('import/xlsx-reader.js'), $footer);
        wp_enqueue_script('waeverstad-import', $url . 'import/import.js', [], $version('import/import.js'), $footer);
        wp_enqueue_script('waeverstad-import-grid', $url . 'import/import-grid.js', ['waeverstad-import', 'waeverstad-xlsx'], $version('import/import-grid.js'), $footer);
        wp_enqueue_script('waeverstad-schedule-admin', $url . 'admin.js', ['waeverstad-xlsx', 'waeverstad-import', 'waeverstad-import-grid'], $version('admin.js'), $footer);

        // For the preview of the concept.
        wp_enqueue_style('waeverstad-schedule', $url . 'schedule.css', [], $version('schedule.css'));
        wp_enqueue_script('waeverstad-schedule', $url . 'schedule.js', [], $version('schedule.js'), $footer);
    }

    public static function page(): void
    {
        if (!current_user_can(self::CAPABILITY)) {
            wp_die(esc_html__('Je hebt geen toegang tot deze pagina.', 'waeverstad-schedule'), 403);
        }

        $live = Store::get(Store::LIVE);
        $concept = Store::get(Store::CONCEPT);
        $notice = self::takeNotice();
        ?>
        <div class="wrap wvs-admin">
            <h1>Programma</h1>
            <?php self::printNotice($notice); ?>

            <div class="wvs-cards">
                <section class="wvs-card">
                    <h2>Op de site</h2>
                    <?php if ($live !== null) : ?>
                        <p><?php echo self::describe($live); ?></p>
                    <?php else : ?>
                        <p><?php echo esc_html(self::describeBundled()); ?></p>
                    <?php endif; ?>
                    <p class="description">Dit zien bezoekers op elke pagina met <code>[waeverstad_schedule]</code>.</p>
                    <?php if (Store::hasPrevious()) : ?>
                        <?php self::actionForm('revert', 'Vorige versie terugzetten', 'button'); ?>
                    <?php endif; ?>
                </section>

                <section class="wvs-card<?php echo $concept !== null ? ' wvs-card--concept' : ''; ?>">
                    <h2>Concept</h2>
                    <?php if ($concept !== null) : ?>
                        <p><?php echo self::describe($concept); ?></p>
                        <p class="description">Alleen zichtbaar voor ingelogde redacteuren, op een pagina met <code>[waeverstad_schedule source="concept"]</code>, en hieronder.</p>
                        <div class="wvs-actions">
                            <?php self::actionForm('publish', 'Publiceren op de site', 'button button-primary'); ?>
                            <?php self::actionForm('discard', 'Concept weggooien', 'button-link wvs-danger'); ?>
                        </div>
                    <?php else : ?>
                        <p>Er is geen concept. Upload hieronder een programma; het komt dan eerst hier te staan, nog niet op de site.</p>
                    <?php endif; ?>
                </section>
            </div>

            <section class="wvs-card wvs-upload">
                <h2>Programma uploaden</h2>
                <p>Kies het ingevulde invulbestand (.xlsx). Het wordt hier in je browser gecontroleerd; klopt alles, dan bewaar je het als concept.</p>
                <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" id="wvs-upload-form">
                    <input type="hidden" name="action" value="waeverstad_schedule_upload">
                    <?php wp_nonce_field('waeverstad_schedule_upload'); ?>
                    <input type="hidden" name="schedule" value="">
                    <input type="hidden" name="file_name" value="">
                    <p>
                        <label for="wvs-file" class="wvs-label">Excel-bestand</label>
                        <input type="file" id="wvs-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                    </p>
                    <div class="wvs-check" role="status" aria-live="polite"></div>
                    <p><button type="submit" class="button button-primary" disabled>Opslaan als concept</button></p>
                    <noscript><p>Voor het inlezen van het bestand is JavaScript nodig.</p></noscript>
                </form>
            </section>

            <?php if ($concept !== null) : ?>
                <details class="wvs-card wvs-preview" open>
                    <summary>Voorbeeld van het concept</summary>
                    <p class="description">Met de stijl van de plugin; op de site komen de lettertypes van het thema erbij.</p>
                    <div class="wvs-preview-canvas"><?php echo self::render($concept['data']); ?></div>
                </details>
            <?php endif; ?>
        </div>
        <?php
    }

    /** Renderer output is escaped by the renderer itself. */
    private static function render(array $data): string
    {
        try {
            return (new Renderer($data))->render();
        } catch (\Throwable $error) {
            error_log('Waeverstad Schedule: ' . $error->getMessage());

            return '<p>Het voorbeeld kon niet worden getoond.</p>';
        }
    }

    private static function describe(array $record): string
    {
        $data = $record['data'];
        $days = $data['days'] ?? [];
        $user = get_userdata((int) ($record['user'] ?? 0));
        $first = $days[0]['date'] ?? '';
        $last = $days[count($days) - 1]['date'] ?? '';
        $range = $first !== '' ? wp_date('j F', strtotime($first . ' 12:00 UTC'), new \DateTimeZone('UTC')) . ' t/m ' . wp_date('j F Y', strtotime($last . ' 12:00 UTC'), new \DateTimeZone('UTC')) : '';

        $parts = [];
        $parts[] = '<strong>' . esc_html(self::plural(Validator::countItems($data), 'act', 'acts') . ' op ' . self::plural(count($days), 'dag', 'dagen')) . '</strong>' . ($range !== '' ? ', ' . esc_html($range) : '');
        $upload = 'Geüpload ' . wp_date('j F Y \o\m H:i', (int) ($record['time'] ?? 0));
        if ($user) {
            $upload .= ' door ' . $user->display_name;
        }
        if (!empty($record['file'])) {
            $upload .= ' (' . $record['file'] . ')';
        }
        $parts[] = esc_html($upload . '.');

        return implode('<br>', $parts);
    }

    private static function describeBundled(): string
    {
        $data = waeverstad_schedule_data();
        if ($data === null) {
            return 'Nog niets: er is geen programma geüpload en het voorbeeldbestand van de plugin ontbreekt.';
        }

        return 'Het voorbeeldprogramma dat bij de plugin zit (' . ($data['year'] ?? '?') . '). Er is nog geen programma gepubliceerd.';
    }

    private static function plural(int $n, string $one, string $many): string
    {
        return $n . ' ' . ($n === 1 ? $one : $many);
    }

    private static function actionForm(string $action, string $label, string $class): void
    {
        ?>
        <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" class="wvs-inline-form">
            <input type="hidden" name="action" value="<?php echo esc_attr('waeverstad_schedule_' . $action); ?>">
            <?php wp_nonce_field('waeverstad_schedule_' . $action); ?>
            <button type="submit" class="<?php echo esc_attr($class); ?>"><?php echo esc_html($label); ?></button>
        </form>
        <?php
    }

    // Handlers (admin-post.php)

    public static function upload(): void
    {
        self::guard('upload');

        $json = isset($_POST['schedule']) ? (string) wp_unslash($_POST['schedule']) : '';
        if ($json === '') {
            self::finish('error', 'Kies eerst een Excel-bestand.');
        }
        if (strlen($json) > self::MAX_JSON_BYTES) {
            self::finish('error', 'Het programma is te groot om op te slaan.');
        }
        $input = json_decode($json, true, 32);
        $result = Validator::clean($input);
        if ($result['data'] === null) {
            self::finish('error', 'Het programma is niet opgeslagen:', $result['errors']);
        }

        $file = isset($_POST['file_name']) ? sanitize_text_field(wp_unslash($_POST['file_name'])) : '';
        Store::saveConcept($result['data'], mb_substr($file, 0, 120), get_current_user_id());
        $data = $result['data'];
        self::finish('success', 'Opgeslagen als concept: ' . self::plural(Validator::countItems($data), 'act', 'acts') . ' op ' . self::plural(count($data['days']), 'dag', 'dagen') . '. Het staat nog niet op de site.');
    }

    public static function publish(): void
    {
        self::guard('publish');
        if (!Store::publish()) {
            self::finish('error', 'Er is geen concept om te publiceren.');
        }
        self::liveChanged();
        self::finish('success', 'Het concept staat nu op de site. De vorige versie is bewaard en kan worden teruggezet.');
    }

    public static function discard(): void
    {
        self::guard('discard');
        Store::discardConcept();
        self::finish('success', 'Het concept is weggegooid.');
    }

    public static function revert(): void
    {
        self::guard('revert');
        if (!Store::revert()) {
            self::finish('error', 'Er is geen vorige versie.');
        }
        self::liveChanged();
        self::finish('success', 'De vorige versie staat weer op de site. Wat er stond, is nu de vorige versie.');
    }

    /**
     * Cached pages still hold the old timeline. waeverstadfeest.nl runs
     * LiteSpeed Cache, so purge that; other caches can hook the action.
     */
    private static function liveChanged(): void
    {
        do_action('litespeed_purge_all');
        do_action('waeverstad_schedule_live_changed');
    }

    private static function guard(string $action): void
    {
        if (!current_user_can(self::CAPABILITY)) {
            wp_die(esc_html__('Je hebt geen toegang tot deze pagina.', 'waeverstad-schedule'), 403);
        }
        check_admin_referer('waeverstad_schedule_' . $action);
    }

    /** @param string[] $list */
    private static function finish(string $type, string $message, array $list = []): void
    {
        set_transient('waeverstad_schedule_notice_' . get_current_user_id(), ['type' => $type, 'message' => $message, 'list' => $list], 120);
        wp_safe_redirect(admin_url('admin.php?page=' . self::SLUG));
        exit;
    }

    private static function takeNotice(): ?array
    {
        $key = 'waeverstad_schedule_notice_' . get_current_user_id();
        $notice = get_transient($key);
        delete_transient($key);

        return is_array($notice) ? $notice : null;
    }

    private static function printNotice(?array $notice): void
    {
        if ($notice === null) {
            return;
        }
        $class = $notice['type'] === 'success' ? 'notice-success' : 'notice-error';
        echo '<div class="notice ' . esc_attr($class) . '"><p>' . esc_html((string) $notice['message']) . '</p>';
        if (!empty($notice['list'])) {
            echo '<ul class="wvs-list">';
            foreach ((array) $notice['list'] as $item) {
                echo '<li>' . esc_html((string) $item) . '</li>';
            }
            echo '</ul>';
        }
        echo '</div>';
    }
}
