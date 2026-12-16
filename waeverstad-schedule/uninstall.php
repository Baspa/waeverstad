<?php
/**
 * Removes the uploaded programmes (live, concept, previous) when the plugin is
 * deleted in WordPress. Deactivating keeps them.
 */

defined('WP_UNINSTALL_PLUGIN') || exit;

foreach (['waeverstad_schedule_live', 'waeverstad_schedule_concept', 'waeverstad_schedule_previous'] as $option) {
    delete_option($option);
}
