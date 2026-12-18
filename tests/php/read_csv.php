<?php
// Reads a CSV the way the site's Bulk Post Upload does and prints the rows as JSON.
// Usage: php read_csv.php <SITE_DIR> <csv file>
// When the site folder is present, its own importer (app/Traits/CsvImportTrait.php) is used.
// Otherwise the same reading rules are applied here: UTF-8 BOM skipped, ';' or ',' detected from the
// header, fgetcsv with '"' quotes and '\' escape, lower-case trimmed headers, empty rows skipped,
// short rows padded, long rows cut, values trimmed.
$trait = rtrim($argv[1] ?? '', '/') . '/app/Traits/CsvImportTrait.php';

if (is_file($trait)) {
    require $trait;
    $reader = new class {
        use App\Traits\CsvImportTrait;

        public function rows(string $path): array
        {
            $out = [];
            foreach ($this->readCsv($path) as $row) {
                $out[] = $row;
            }
            return $out;
        }
    };
    echo json_encode($reader->rows($argv[2]), JSON_UNESCAPED_UNICODE);
    exit;
}

$handle = fopen($argv[2], 'r');
if (fread($handle, 3) !== "\xEF\xBB\xBF") {
    rewind($handle);
}
$pos = ftell($handle);
$line = ltrim((string)fgets($handle), "\xEF\xBB\xBF \t");
fseek($handle, $pos);
$delimiter = substr_count($line, ';') > substr_count($line, ',') ? ';' : ',';

$headers = array_map(fn($h) => strtolower(trim((string)$h)), fgetcsv($handle, 0, $delimiter, '"', '\\') ?: []);
$out = [];
while (($row = fgetcsv($handle, 0, $delimiter, '"', '\\')) !== false) {
    if ($row === [null] || empty(array_filter($row, fn($c) => $c !== null && trim($c) !== ''))) {
        continue;
    }
    if (count($row) < count($headers)) {
        $row = array_pad($row, count($headers), '');
    } elseif (count($row) > count($headers)) {
        $row = array_slice($row, 0, count($headers));
    }
    $out[] = array_map(static fn($v) => is_string($v) ? trim($v) : $v, array_combine($headers, $row));
}
echo json_encode($out, JSON_UNESCAPED_UNICODE);
