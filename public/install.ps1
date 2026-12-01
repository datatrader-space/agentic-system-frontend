# AADML Code installer for Windows (ADM-1407): installs the `aadml-code` command line, with its own Node.js runtime,
# without VS Code and without a Node.js of yours. Windows PowerShell 5.1 and PowerShell 7.
#
#   irm https://aadml.com/install.ps1 | iex
#   & ([scriptblock]::Create((irm https://aadml.com/install.ps1))) -Uninstall
#
# What it does: finds this computer's platform (x64 or arm64; refuses anything else), downloads the release manifest
# (latest.json) of github.com/aadml/aadml-code over HTTPS (TLS 1.2 or newer; redirects followed one by one and only to
# GitHub's release hosts), downloads this platform's .zip, checks its SHA-256 and size against the manifest BEFORE
# unpacking it, installs it to %USERPROFILE%\.aadml\versions\<version>\ with the launcher at
# %USERPROFILE%\.aadml\bin\aadml-code.cmd, and adds that folder to your user PATH once. Running it again for the same
# version changes nothing. No administrator rights; nothing written outside your profile and a private temporary
# folder (removed); nothing downloaded is ever run by this script.
#
# Environment (for tests): AADML_CODE_INSTALL_BASE  where latest.json is (default: the latest GitHub release);
#                          AADML_CODE_INSTALL_SKIP_PATH=1  leave the user PATH unchanged;
#                          AADML_CODE_INSTALL_NO_MAIN=1    define the functions only (the PATH tests dot-source this).
param([switch]$Uninstall)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$script:DefaultBase = 'https://github.com/aadml/aadml-code/releases/latest/download'
$script:AllowedHosts = @('github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com')
$script:AllowLoopbackHttp = $false

function Stop-Install([string]$Message) {
    throw "aadml-code installer: $Message"
}

# ---- the user PATH: pure functions (tested on their own) and the registry write ----

function Test-PathEntry([string]$PathValue, [string]$Entry) {
    $want = $Entry.TrimEnd('\')
    foreach ($p in ($PathValue -split ';')) {
        if ($p -and ($p.TrimEnd('\') -ieq $want)) { return $true }
    }
    return $false
}

function Add-PathEntry([string]$PathValue, [string]$Entry) {
    if (Test-PathEntry $PathValue $Entry) { return $PathValue }
    $parts = @(($PathValue -split ';') | Where-Object { $_ })
    return (@($Entry) + $parts) -join ';'
}

function Remove-PathEntry([string]$PathValue, [string]$Entry) {
    $want = $Entry.TrimEnd('\')
    return (@(($PathValue -split ';') | Where-Object { $_ -and ($_.TrimEnd('\') -ine $want) }) -join ';')
}

function Set-UserPath([scriptblock]$Change, [string]$Entry) {
    # HKCU\Environment Path, read without expanding %VARIABLES% and written back as REG_EXPAND_SZ, so entries such as
    # %USERPROFILE%\bin stay as they were; then a broadcast so new terminals see the change.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    try {
        $old = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $new = & $Change $old $Entry
        if ($new -ne $old) {
            $key.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]::ExpandString)
            [Environment]::SetEnvironmentVariable('AADML_CODE_PATH_REFRESH', '1', 'User')
            [Environment]::SetEnvironmentVariable('AADML_CODE_PATH_REFRESH', $null, 'User')
            return $true
        }
        return $false
    } finally {
        $key.Close()
    }
}

# ---- downloads ----

function Initialize-Network {
    # TLS 1.2 (and 1.3 where this .NET has it); never anything older.
    $tls = [Net.SecurityProtocolType]::Tls12
    try { $tls = $tls -bor [Net.SecurityProtocolType]::Tls13 } catch { $null = $_ }
    [Net.ServicePointManager]::SecurityProtocol = $tls
    Add-Type -AssemblyName System.Net.Http
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $script:Http = New-Object System.Net.Http.HttpClient($handler)
    $script:Http.Timeout = [TimeSpan]::FromMinutes(15)
    $script:Http.DefaultRequestHeaders.UserAgent.ParseAdd('aadml-code-installer')
}

function Get-InstallBase {
    $base = $env:AADML_CODE_INSTALL_BASE
    if (-not $base) { return $script:DefaultBase }
    $u = $null
    if (-not [Uri]::TryCreate($base, [UriKind]::Absolute, [ref]$u)) { Stop-Install 'AADML_CODE_INSTALL_BASE is not a URL' }
    if ($u.UserInfo) { Stop-Install 'AADML_CODE_INSTALL_BASE must not carry a user name or password' }
    if ($u.Scheme -eq 'http' -and ($u.Host -eq '127.0.0.1' -or $u.Host -eq 'localhost')) { $script:AllowLoopbackHttp = $true }
    elseif ($u.Scheme -ne 'https') { Stop-Install 'AADML_CODE_INSTALL_BASE must be an https:// URL (http:// only on 127.0.0.1 or localhost)' }
    $script:AllowedHosts += $u.Host
    return $base.TrimEnd('/')
}

function Assert-Url([Uri]$Url) {
    $httpOk = ($Url.Scheme -eq 'https') -or ($script:AllowLoopbackHttp -and $Url.Scheme -eq 'http' -and ($Url.Host -eq '127.0.0.1' -or $Url.Host -eq 'localhost'))
    if (-not $httpOk) { Stop-Install "refused a download that is not HTTPS: $($Url.GetLeftPart([UriPartial]::Authority))" }
    if ($Url.UserInfo) { Stop-Install 'refused a download URL that carries a user name or password' }
    if ($script:AllowedHosts -notcontains $Url.Host) { Stop-Install "refused a download from $($Url.Host) (only $($script:AllowedHosts -join ', '))" }
}

# GET with redirects followed here, each hop checked; the body goes to $OutFile, at most $MaxBytes.
function Save-Url([string]$Url, [string]$OutFile, [long]$MaxBytes) {
    $u = [Uri]$Url
    for ($hop = 0; $hop -le 5; $hop++) {
        Assert-Url $u
        $res = $script:Http.GetAsync($u, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
        try {
            $code = [int]$res.StatusCode
            if ($code -ge 300 -and $code -lt 400) {
                if (-not $res.Headers.Location) { Stop-Install "$($u.Host) answered $code without a location" }
                $u = New-Object Uri($u, $res.Headers.Location)
                continue
            }
            if (-not $res.IsSuccessStatusCode) { Stop-Install "$($u.Host) answered HTTP $code for $($u.Segments[-1])" }
            $in = $res.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
            $out = [System.IO.File]::Open($OutFile, [System.IO.FileMode]::CreateNew)
            try {
                $buf = New-Object byte[] 65536
                $total = [long]0
                while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
                    $total += $n
                    if ($total -gt $MaxBytes) { Stop-Install 'the download is larger than the release manifest says; refused, nothing was installed' }
                    $out.Write($buf, 0, $n)
                }
            } finally {
                $out.Dispose()
                $in.Dispose()
            }
            return
        } finally {
            $res.Dispose()
        }
    }
    Stop-Install "too many redirects for $Url"
}

# ---- the platform and the install folder ----

function Get-Target {
    $arch = $env:PROCESSOR_ARCHITEW6432
    if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
    switch ($arch) {
        'AMD64' { return 'win32-x64' }
        'ARM64' { return 'win32-arm64' }
        default { Stop-Install "AADML Code has no build for this processor ($arch); Windows builds are x64 and arm64" }
    }
}

function Get-Root {
    $homeDir = $env:USERPROFILE
    if (-not $homeDir -or -not (Test-Path -LiteralPath $homeDir -PathType Container)) { Stop-Install 'USERPROFILE is not set to a folder' }
    return (Join-Path $homeDir '.aadml')
}

function Write-Atomic([string]$Path, [byte[]]$Bytes) {
    $tmp = "$Path.tmp-$PID"
    [System.IO.File]::WriteAllBytes($tmp, $Bytes)
    if (Test-Path -LiteralPath $Path) { [System.IO.File]::Replace($tmp, $Path, $null) } else { [System.IO.File]::Move($tmp, $Path) }
}

function Install-AadmlCode {
    Initialize-Network
    $base = Get-InstallBase
    $target = Get-Target
    $root = Get-Root
    $bin = Join-Path $root 'bin'
    $versions = Join-Path $root 'versions'
    # A runtime that `aadml-code uninstall` had to move away while it ran (it cannot delete itself).
    Get-ChildItem -LiteralPath ([System.IO.Path]::GetTempPath()) -Filter 'aadml-code-removed-*' -File -ErrorAction SilentlyContinue |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
    $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('aadml-code-install-' + [Guid]::NewGuid().ToString('N'))
    # A private temporary folder: only this user (and SYSTEM, Administrators) can read it, as under %TEMP%.
    $null = New-Item -ItemType Directory -Path $tmp
    try {
        $manifestFile = Join-Path $tmp 'latest.json'
        Save-Url "$base/latest.json" $manifestFile 65536
        try { $m = Get-Content -LiteralPath $manifestFile -Raw | ConvertFrom-Json } catch { Stop-Install 'the release manifest is not JSON' }
        $version = [string]$m.version
        if ($version -notmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') { Stop-Install 'the release manifest has no valid version' }
        $entry = $m.platforms.PSObject.Properties[$target]
        if (-not $entry) { Stop-Install "AADML Code $version has no build for $target" }
        $url = [string]$entry.Value.url
        $sum = [string]$entry.Value.sha256
        $size = [long]$entry.Value.size
        if ($sum -cnotmatch '^[0-9a-f]{64}$') { Stop-Install "the release manifest has no valid SHA-256 for $target" }
        if ($size -le 0) { Stop-Install "the release manifest has no valid size for $target" }

        $currentFile = Join-Path $versions 'current'
        $launcher = Join-Path $bin 'aadml-code.cmd'
        if ((Test-Path -LiteralPath $currentFile) -and ((Get-Content -LiteralPath $currentFile -Raw).Trim() -eq $version) -and (Test-Path -LiteralPath (Join-Path $versions "$version\cli.cjs")) -and (Test-Path -LiteralPath $launcher)) {
            Write-Output "AADML Code $version is already installed in $root; nothing to do."
            Add-ToUserPath $bin
            return
        }

        Write-Output "Downloading AADML Code $version for $target..."
        $archive = Join-Path $tmp 'archive.zip'
        Save-Url $url $archive $size
        if ((Get-Item -LiteralPath $archive).Length -ne $size) { Stop-Install "the download's size is not the one in the release manifest; refused, nothing was installed" }
        $got = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($got -ne $sum) { Stop-Install 'the download does not match the SHA-256 in the release manifest; refused, nothing was installed' }
        Write-Output "Checked: SHA-256 $sum"

        # The archive is flat: refuse any entry with a folder, a '..' or an absolute path before unpacking.
        $zip = [System.IO.Compression.ZipFile]::OpenRead($archive)
        try {
            $names = @($zip.Entries | ForEach-Object { $_.FullName })
        } finally {
            $zip.Dispose()
        }
        foreach ($n in $names) {
            if ($n -notmatch '^[A-Za-z0-9_][A-Za-z0-9._-]*$' -or $n.Contains('..')) { Stop-Install "the archive holds an entry with a name that is not allowed: $n" }
        }
        foreach ($need in @('cli.cjs', 'tui.mjs', 'node.exe', 'aadml-code.cmd')) {
            if ($names -notcontains $need) { Stop-Install "the archive lacks $need" }
        }
        $null = New-Item -ItemType Directory -Force -Path $versions
        $staging = Join-Path $versions ('.staging-' + [Guid]::NewGuid().ToString('N'))
        try {
            [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $staging)
            $previous = $null
            if (Test-Path -LiteralPath $currentFile) { $previous = (Get-Content -LiteralPath $currentFile -Raw).Trim() }
            $dest = Join-Path $versions $version
            if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
            Move-Item -LiteralPath $staging -Destination $dest
        } finally {
            if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue }
        }

        $null = New-Item -ItemType Directory -Force -Path $bin
        foreach ($l in @('aadml-code.cmd', 'aadml-code')) {
            $src = Join-Path $dest $l
            if (Test-Path -LiteralPath $src) { Write-Atomic (Join-Path $bin $l) ([System.IO.File]::ReadAllBytes($src)) }
        }
        Write-Atomic $currentFile ([System.Text.Encoding]::ASCII.GetBytes($version))

        # Keep this version and the previous one (rollback); remove older ones (one still running stays until later).
        Get-ChildItem -LiteralPath $versions -Directory | Where-Object { $_.Name -match '^[0-9]+\.[0-9]+\.[0-9]+$' -and $_.Name -ne $version -and $_.Name -ne $previous } |
            ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }

        Write-Output "Installed AADML Code $version in $dest"
        Write-Output "Launcher: $launcher"
        Add-ToUserPath $bin
        Write-Output ''
        Write-Output 'To start: open a new terminal, go to your project folder, and run: aadml-code'
        Write-Output 'Check the install with: aadml-code doctor'
    } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
        if ($script:Http) { $script:Http.Dispose() }
    }
}

function Add-ToUserPath([string]$Bin) {
    if ($env:AADML_CODE_INSTALL_SKIP_PATH -eq '1') { Write-Output 'PATH: not changed (AADML_CODE_INSTALL_SKIP_PATH=1)'; return }
    if (Set-UserPath ${function:Add-PathEntry} $Bin) { Write-Output "PATH: added $Bin to your user PATH (new terminals see it)" }
    else { Write-Output "PATH: $Bin is already in your user PATH" }
    if (-not (Test-PathEntry $env:Path $Bin)) { $env:Path = "$Bin;$env:Path" }
}

function Uninstall-AadmlCode {
    $root = Get-Root
    $bin = Join-Path $root 'bin'
    if (-not (Test-Path -LiteralPath $root)) { Write-Output "AADML Code is not installed in $root; nothing to do."; return }
    if ($env:AADML_CODE_INSTALL_SKIP_PATH -eq '1') { Write-Output 'PATH: not changed (AADML_CODE_INSTALL_SKIP_PATH=1)' }
    elseif (Set-UserPath ${function:Remove-PathEntry} $bin) { Write-Output "PATH: removed $bin from your user PATH" }
    foreach ($p in @($bin, (Join-Path $root 'versions'), (Join-Path $root 'update-state.json'))) {
        if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
    }
    Write-Output "Removed $bin and $(Join-Path $root 'versions'). Your sign-in, settings and sessions in $root were kept."
}

if ($env:AADML_CODE_INSTALL_NO_MAIN -ne '1') {
    if ($Uninstall) { Uninstall-AadmlCode } else { Install-AadmlCode }
}
