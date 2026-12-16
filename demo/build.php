<?php
/**
 * Builds the public demo pages (GitHub Pages) with the same renderer as the plugin.
 *
 *   php demo/build.php
 *
 * Output in docs/:
 * - index.html      the concept: the new programme page with the 2026 sample
 * - prototype.html  upload an Excel file (the template) and see the timeline it makes
 * - assets/         styles, scripts, images, fonts and the example Excel file
 *
 * The example Excel file is made by demo/build-template.py; run that first when
 * schedule.json changes.
 *
 * The site's display face (Intro Rust) is a commercial font and is not shipped
 * here; the demo uses Lilita One as a stand-in. On the real site the plugin
 * picks up Intro Rust from the theme automatically. Lilita One and Poppins are
 * OFL fonts, self-hosted from demo/assets/fonts so the pages make no requests to Google.
 */

declare(strict_types=1);

require __DIR__ . '/../waeverstad-schedule/includes/class-renderer.php';

use Waeverstad\Schedule\Renderer;

$root = dirname(__DIR__);
$plugin = $root . '/waeverstad-schedule';
$sourceAssets = __DIR__ . '/assets';
$prototypeSource = __DIR__ . '/prototype';
$out = $root . '/docs';

$data = json_decode((string) file_get_contents($plugin . '/data/schedule.json'), true, 512, JSON_THROW_ON_ERROR);
$schedule = (new Renderer($data))->render();

// Files copied to docs/assets, and a version string so browsers pick up changes.
$copies = [
    $plugin . '/assets/schedule.css' => 'schedule.css',
    $plugin . '/assets/schedule.js' => 'schedule.js',
    $sourceAssets . '/site.css' => 'site.css',
    $prototypeSource . '/prototype.css' => 'prototype/prototype.css',
    $prototypeSource . '/renderer.js' => 'prototype/renderer.js',
    // The Excel reader and importers belong to the plugin (its admin upload uses them too).
    $plugin . '/assets/import/xlsx-reader.js' => 'prototype/xlsx-reader.js',
    $plugin . '/assets/import/import.js' => 'prototype/import.js',
    $plugin . '/assets/import/import-grid.js' => 'prototype/import-grid.js',
    $prototypeSource . '/prototype.js' => 'prototype/prototype.js',
    $sourceAssets . '/waeverstad-programma-voorbeeld.xlsx' => 'waeverstad-programma-voorbeeld.xlsx',
];
foreach (['background.webp', 'hero.webp', 'logo.webp', 'favicon.png'] as $file) {
    $copies[$sourceAssets . '/' . $file] = $file;
}
foreach (glob($sourceAssets . '/fonts/*') as $file) {
    $copies[$file] = 'fonts/' . basename($file);
}
$version = substr(md5(implode('', array_map(fn ($file) => (string) file_get_contents($file), array_keys($copies)))), 0, 8);

function page(string $title, string $bar, string $main, string $footer, string $head = '', string $scripts = ''): string
{
    global $version;

    return <<<HTML
<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{$title}</title>
<link rel="preload" href="assets/fonts/LilitaOne-Regular.ttf" as="font" type="font/ttf" crossorigin>
<link rel="icon" href="assets/favicon.png" sizes="192x192">
<link rel="stylesheet" href="assets/site.css?v={$version}">
<link rel="stylesheet" href="assets/schedule.css?v={$version}">
{$head}
</head>
<body>
<div class="demo-bar">{$bar}</div>
<header class="site-head">
  <div class="site-nav">
    <a href="https://waeverstadfeest.nl/" aria-label="Waeverstad Feest! home"><img src="assets/logo.webp" alt="Waeverstad Feest!" width="196" height="64"></a>
    <ul>
      <li><a href="https://waeverstadfeest.nl/info/">Info</a></li>
      <li><a href="https://waeverstadfeest.nl/fotos/">Foto's '26</a></li>
      <li><a href="./" aria-current="page">Programma</a></li>
      <li><a href="https://waeverstadfeest.nl/tickets/">Tickets</a></li>
      <li><a class="donate" href="https://waeverstadfeest.nl/doneren/">Doneren</a></li>
    </ul>
    <span class="burger" aria-hidden="true"><i></i><i></i><i></i></span>
  </div>
</header>
<main><div class="row">
{$main}
</div></main>
<footer class="demo-foot">{$footer}</footer>
<script src="assets/schedule.js?v={$version}" defer></script>
{$scripts}
</body>
</html>
HTML;
}

// Concept page
$simulations = [
    ['Zaterdag 14 feb, 16:20', '2026-02-14T16:20'],
    ['Vrijdag 13 feb, 15:20', '2026-02-13T15:20'],
    ['Maandag 16 feb, 21:10', '2026-02-16T21:10'],
    ['Buiten carnaval', ''],
];
$links = '';
foreach ($simulations as [$label, $moment]) {
    $href = $moment === '' ? './' : '?now=' . $moment;
    $links .= '<a href="' . htmlspecialchars($href) . '" data-now="' . htmlspecialchars($moment) . '">' . htmlspecialchars($label) . '</a>';
}
$markCurrent = <<<'HTML'
<script>
(function () {
  var now = new URLSearchParams(location.search).get('now') || '';
  document.querySelectorAll('.demo-bar nav a').forEach(function (a) {
    if (a.getAttribute('data-now') === now) a.setAttribute('aria-current', 'true');
  });
})();
</script>
HTML;
$concept = page(
    'Programma | Waeverstadfeest (concept)',
    '<strong>Concept</strong><span>Nieuwe programmapagina met het voorbeeldprogramma van 2026. Bekijk alsof het nu is:</span><nav>' . $links . '</nav>'
        . '<a class="demo-switch" href="prototype.html">Prototype: Excel uploaden</a>',
    $schedule,
    'Concept voor waeverstadfeest.nl. Het programma is het voorbeeld van 2026; het lettertype is een vervanger.',
    '',
    $markCurrent
);

// Prototype page: the same timeline, plus an upload that rebuilds it from an Excel file.
$upload = <<<HTML
<section class="upload" aria-labelledby="upload-title">
  <div class="upload-intro">
    <h2 id="upload-title">Programma uploaden</h2>
    <p>Zo kan het programma straks op de site komen: een Excel-bestand erin, de tijdlijn eruit. Probeer het met het voorbeeld of met een eigen versie.</p>
    <ol class="upload-steps">
      <li><span><a href="assets/waeverstad-programma-voorbeeld.xlsx?v={$version}" download>Download het voorbeeld-Excel</a>: het programma van 2026, met maandag al in de nieuwe vorm.</span></li>
      <li><span>Pas het aan in Excel, Numbers of Google Sheets en bewaar het als .xlsx.</span></li>
      <li><span>Kies het bestand met de rode knop of sleep het in het vak. Klopt er iets niet, dan zie je per rij wat je moet aanpassen.</span></li>
    </ol>
    <p class="upload-legacy"><b>Tijdelijk:</b> het oude rooster-Excel (de tijdtabel met kwartieren) kan ook. Dan komen de acts uit dat rooster op de tijdlijn, zonder horeca.</p>
  </div>
  <div class="dropzone" data-dropzone>
    <input type="file" id="upload-file" class="upload-input" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
    <label for="upload-file">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4.5 14.5v3.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3.5"/></svg>
      <span class="dropzone-button">Kies een Excel-bestand</span>
      <span class="dropzone-hint">of sleep het hierheen</span>
    </label>
  </div>
  <p class="upload-privacy">Het bestand blijft op je eigen computer: deze pagina leest het in je browser en verstuurt of bewaart niets.</p>
  <div class="upload-result" role="status" aria-live="polite"></div>
</section>
<div id="preview">
{$schedule}
</div>
HTML;
$prototype = page(
    'Programma uploaden | Waeverstadfeest (prototype)',
    '<strong>Prototype</strong><span>Excel uploaden en meteen zien hoe de programmapagina wordt.</span>'
        . '<a class="demo-switch" href="./">Terug naar het concept</a>',
    $upload,
    'Prototype voor waeverstadfeest.nl. Er wordt niets opgeslagen: na het verversen staat het voorbeeld er weer.',
    '<link rel="stylesheet" href="assets/prototype/prototype.css?v=' . $version . '">',
    implode("\n", array_map(
        fn ($file) => '<script src="assets/prototype/' . $file . '?v=' . $version . '" defer></script>',
        ['renderer.js', 'xlsx-reader.js', 'import.js', 'import-grid.js', 'prototype.js']
    ))
);

@mkdir($out . '/assets/fonts', 0777, true);
@mkdir($out . '/assets/prototype', 0777, true);
file_put_contents($out . '/index.html', $concept);
file_put_contents($out . '/prototype.html', $prototype);
foreach ($copies as $from => $to) {
    copy($from, $out . '/assets/' . $to);
}
touch($out . '/.nojekyll');

echo "docs/index.html\ndocs/prototype.html\n";
