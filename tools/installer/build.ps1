param([switch]$SmokeTest)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$app = Join-Path $root 'dist\Framebox-win32-x64'
$work = Join-Path $root 'artifacts\installer'
$output = Join-Path $root 'dist\Framebox-Setup.exe'
New-Item -ItemType Directory -Force -Path $work | Out-Null

$needed = @(
    'Framebox.exe', 'LICENSE', 'LICENSES.chromium.html',
    'resources\app\package.json', 'resources\app\main.js',
    'resources\app\LICENSE', 'resources\app\THIRD-PARTY-NOTICES.md',
    'resources\app\node_modules\ffmpeg-static\ffmpeg.exe',
    'resources\app\node_modules\ffmpeg-static\ffmpeg.exe.LICENSE',
    'resources\app\node_modules\ffprobe-static\bin\win32\x64\ffprobe.exe',
    'resources\app\node_modules\ffprobe-static\LICENSE'
)
foreach ($file in $needed) {
    if (!(Test-Path -LiteralPath (Join-Path $app $file) -PathType Leaf)) {
        throw "Missing $file. Run npm run package first."
    }
}
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$packaged = (Get-Content -LiteralPath (Join-Path $app 'resources\app\package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $version -ne $packaged) {
    throw 'Use a packaged build matching the project release version (major.minor.patch).'
}

# Portable compiler from the NSIS project's release directory. Pin the archive
# before unpacking it, including when a cached ZIP is reused offline.
$archive = Join-Path $work 'nsis-3.13.zip'
$compiler = Join-Path $work 'nsis-3.13\makensis.exe'
$checksum = 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8'
if (!(Test-Path -LiteralPath $archive)) {
    $url = 'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.13/nsis-3.13.zip'
    & curl.exe --fail --show-error --location --retry 2 --output "$archive.part" $url
    if ($LASTEXITCODE) { throw 'The NSIS compiler download failed.' }
    Move-Item -LiteralPath "$archive.part" -Destination $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $checksum) {
    throw "Invalid NSIS archive. Check $archive and retry."
}
& tar.exe -mxf $archive -C $work
if ($LASTEXITCODE) { throw 'Cannot unpack the NSIS compiler.' }

# A single file list drives both installation and removal. Never recursively
# delete an install directory, which might contain a user's own files.
$files = Get-ChildItem -LiteralPath $app -Recurse -File -Force | ForEach-Object {
    $_.FullName.Substring($app.Length + 1)
} | Sort-Object

$dirs = @{}
$lastDir = $null
$install = foreach ($path in $files) {
    $dir = [IO.Path]::GetDirectoryName($path)
    if ($dir -ne $lastDir) {
        $target = if ($dir) { '$INSTDIR\' + $dir } else { '$INSTDIR' }
        'SetOutPath "' + $target + '"'
        $lastDir = $dir
    }
    'File "${SOURCE}\' + $path + '"'
    while ($dir) {
        $dirs[$dir] = $true
        $dir = [IO.Path]::GetDirectoryName($dir)
    }
}
$manifest = @(
    '!macro InstallFiles'
    $install
    '!macroend'
    '!macro RemoveFiles'
    foreach ($path in $files) { 'Delete "$INSTDIR\' + $path + '"' }
    foreach ($dir in ($dirs.Keys | Sort-Object -Descending)) { 'RMDir "$INSTDIR\' + $dir + '"' }
    '!macroend'
)
[IO.File]::WriteAllLines((Join-Path $work 'payload.nsh'), [string[]]$manifest, [Text.Encoding]::UTF8)

$flags = @('/V2', '/WX', "/DVERSION=$version")
if ($SmokeTest) {
    $stage = (New-Item -ItemType Directory -Path (Join-Path $work ('test-' + [guid]::NewGuid().ToString('N')))).FullName
    $output = Join-Path $stage 'Framebox-Setup.exe'
    $flags += "/DSTAGE=$stage"
}
$oldTemp, $oldTmp = $env:TEMP, $env:TMP
try {
    $env:TEMP = $env:TMP = $work
    & $compiler @flags "/DOUTPUT=$output" (Join-Path $PSScriptRoot 'Framebox.nsi')
    if ($LASTEXITCODE) { throw 'Framebox installer compilation failed.' }
    if ($SmokeTest) {
        # Only the staging build redirects shortcuts and disables uninstall
        # registration. Never execute the production installer in this test.
        $destination = Join-Path $stage 'Framebox-win32-x64'
        $setup = Start-Process -FilePath $output -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
        if ($setup.ExitCode) { throw "Staging installation failed ($($setup.ExitCode))." }
        foreach ($path in $files) {
            $source = Get-FileHash -LiteralPath (Join-Path $app $path)
            $actual = Get-FileHash -LiteralPath (Join-Path $destination $path)
            if ($source.Hash -ne $actual.Hash) { throw "Staging mismatch in $path." }
        }
        $sentinel = Join-Path $destination 'keep-me.txt'
        Set-Content -LiteralPath $sentinel -Value 'Extra file'
        $shortcut = Join-Path $stage 'Start Menu.lnk'
        if (!(Test-Path -LiteralPath $shortcut)) { throw 'Start Menu shortcut missing.' }
        $uninstall = Start-Process -FilePath (Join-Path $destination 'Uninstall.exe') -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
        if ($uninstall.ExitCode -or (Test-Path -LiteralPath $shortcut) -or !(Test-Path -LiteralPath $sentinel) -or
            @(Get-ChildItem -LiteralPath $destination -Force).Count -ne 1) { throw 'Staging uninstall failed.' }
        Write-Host "Verified $($files.Count) files, Start Menu shortcut, and safe removal in $stage."
    }
    Get-FileHash -LiteralPath $output
} finally {
    $env:TEMP, $env:TMP = $oldTemp, $oldTmp
}
