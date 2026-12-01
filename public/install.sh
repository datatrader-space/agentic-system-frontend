#!/bin/sh
# AADML Code installer for macOS and Linux (ADM-1407): installs the `aadml-code` command line, with its own Node.js
# runtime, without VS Code and without a Node.js of yours.
#
#   curl -fsSL https://aadml.com/install.sh | bash
#   curl -fsSL https://aadml.com/install.sh | bash -s -- --uninstall
#
# What it does: finds this computer's platform (refuses one with no build), downloads the release manifest
# (latest.json) of github.com/aadml/aadml-code over HTTPS, downloads this platform's archive, checks its SHA-256 and
# size against the manifest BEFORE unpacking it, installs it to ~/.aadml/versions/<version>/ with the launcher at
# ~/.aadml/bin/aadml-code, and adds ~/.aadml/bin to PATH once (a line in your shell profile). Running it again for the
# same version changes nothing. Nothing is written outside your home folder and the temporary folder it makes (and
# removes); no administrator rights are needed; nothing downloaded is ever run by this script.
#
# Environment (for tests): AADML_CODE_INSTALL_BASE  where latest.json is (default: the latest GitHub release);
#                          AADML_CODE_INSTALL_SKIP_PATH=1  change no shell profile.
set -eu
# shellcheck disable=SC3040 # pipefail where the shell has it (bash, zsh, dash 0.5.11+, busybox ash)
(set -o pipefail) 2>/dev/null && set -o pipefail

DEFAULT_BASE="https://github.com/aadml/aadml-code/releases/latest/download"
ALLOWED_HOSTS="github.com objects.githubusercontent.com release-assets.githubusercontent.com"
MARKER="added by the AADML Code installer"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'aadml-code installer: %s\n' "$*" >&2
  exit 1
}

usage() {
  say "Usage: install.sh [--uninstall]"
  say "  (no option)   install or update AADML Code in ~/.aadml"
  say "  --uninstall   remove ~/.aadml/bin, ~/.aadml/versions and the PATH line; your sign-in, settings and"
  say "                sessions stay (aadml-code uninstall --all removes them too)"
}

# ---- downloads: HTTPS only, redirects only to GitHub's release hosts ----

BASE=${AADML_CODE_INSTALL_BASE:-$DEFAULT_BASE}
BASE=${BASE%/}
ALLOW_HTTP_LOOPBACK=0

host_of() { printf '%s' "$1" | sed -n 's#^[A-Za-z][A-Za-z0-9+.-]*://\([^/?#:]*\).*#\1#p'; }

check_url() {
  case "$1" in
    https://*) ;;
    http://127.0.0.1:* | http://127.0.0.1/* | http://localhost:* | http://localhost/*)
      [ "$ALLOW_HTTP_LOOPBACK" = 1 ] || fail "refused a download that is not HTTPS: $1" ;;
    *) fail "refused a download that is not HTTPS: $1" ;;
  esac
  case "$1" in *@*) fail "refused a download URL that carries a user name or password" ;; esac
  h=$(host_of "$1")
  for a in $ALLOWED_HOSTS; do if [ "$h" = "$a" ]; then return 0; fi; done
  fail "refused a download from ${h:-an unknown host} (only $ALLOWED_HOSTS)"
}

if [ -n "${AADML_CODE_INSTALL_BASE:-}" ]; then
  case "$BASE" in
    https://*) ;;
    http://127.0.0.1:* | http://127.0.0.1/* | http://localhost:* | http://localhost/*) ALLOW_HTTP_LOOPBACK=1 ;;
    *) fail "AADML_CODE_INSTALL_BASE must be an https:// URL (http:// only on 127.0.0.1 or localhost)" ;;
  esac
  ALLOWED_HOSTS="$ALLOWED_HOSTS $(host_of "$BASE")"
fi

DOWNLOADER=""
if command -v curl >/dev/null 2>&1; then
  DOWNLOADER=curl
elif command -v wget >/dev/null 2>&1; then
  DOWNLOADER=wget
fi

# fetch <url> <file>: with curl, every redirect is followed here and its host checked; with wget (no curl on the
# computer, as on a bare Alpine), HTTPS is required and the SHA-256 check below is what protects the archive.
fetch() {
  url=$1
  out=$2
  check_url "$url"
  if [ "$DOWNLOADER" = curl ]; then
    hops=0
    while :; do
      # --proto: no protocol but HTTPS (and HTTP for the loopback test server); TLS 1.2 or newer.
      if [ "$ALLOW_HTTP_LOOPBACK" = 1 ]; then proto="=https,http"; else proto="=https"; fi
      res=$(curl -sS --proto "$proto" --tlsv1.2 --retry 3 --retry-delay 2 --connect-timeout 20 --max-time 900 \
        -A aadml-code-installer -o "$out" -w '%{http_code} %{redirect_url}' "$url") || fail "the download of $url failed"
      code=${res%% *}
      next=${res#* }
      case "$code" in
        2??) return 0 ;;
        30[12378])
          [ -n "$next" ] && [ "$next" != "$res" ] || fail "a redirect without a location from $url"
          hops=$((hops + 1))
          [ "$hops" -le 5 ] || fail "too many redirects for $url"
          check_url "$next"
          url=$next
          ;;
        *) fail "$(host_of "$url") answered HTTP $code for $(basename "${url%%\?*}")" ;;
      esac
    done
  elif [ "$DOWNLOADER" = wget ]; then
    if wget --help 2>&1 | grep -q -- '--https-only'; then
      if [ "$ALLOW_HTTP_LOOPBACK" = 1 ]; then
        wget -q --max-redirect=5 -U aadml-code-installer -O "$out" "$url" || fail "the download of $url failed"
      else
        wget -q --https-only --secure-protocol=TLSv1_2 --max-redirect=5 -U aadml-code-installer -O "$out" "$url" || fail "the download of $url failed"
      fi
    else
      wget -q -U aadml-code-installer -O "$out" "$url" || fail "the download of $url failed"
    fi
  else
    fail "this installer needs curl or wget; install one of them and run it again"
  fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d' ' -f1
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | sed 's/^.*= *//'
  else
    fail "no SHA-256 tool (sha256sum, shasum or openssl) was found, so the download cannot be checked"
  fi
}

size_of() { wc -c <"$1" | tr -d ' '; }

# ---- the platform ----

detect_target() {
  os=$(uname -s)
  arch=$(uname -m)
  case "$arch" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "AADML Code has no build for the $arch processor (builds: macOS and Linux on x64 and arm64, Alpine on x64)" ;;
  esac
  case "$os" in
    Darwin)
      # A shell running under Rosetta reports x86_64 on an Apple silicon Mac: install the native build.
      if [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; fi
      echo "darwin-$arch"
      ;;
    Linux)
      musl=0
      if [ -f /etc/alpine-release ] || ls /lib/ld-musl-* >/dev/null 2>&1 || (ldd --version 2>&1 | grep -qi musl); then musl=1; fi
      if [ "$musl" = 1 ]; then
        [ "$arch" = x64 ] || fail "AADML Code has no build for musl Linux (Alpine) on $arch; only on x64"
        echo "alpine-x64"
      else
        echo "linux-$arch"
      fi
      ;;
    MINGW* | MSYS* | CYGWIN*) fail "on Windows, install from PowerShell: irm https://aadml.com/install.ps1 | iex" ;;
    *) fail "AADML Code has no build for $os (builds: macOS, Linux, Windows)" ;;
  esac
}

# ---- the install folder ----

home=${HOME:-}
[ -n "$home" ] && [ -d "$home" ] || fail "HOME is not set to a folder"
# shellcheck disable=SC1003 # '\' is a backslash in a single-quoted pattern, as meant
case "$home" in *'"'* | *'$'* | *'`'* | *'\'*) fail "the home folder's path has a character a shell profile line cannot hold: $home" ;; esac
ROOT="$home/.aadml"
BIN="$ROOT/bin"
VERSIONS="$ROOT/versions"

TMP=""
cleanup() { if [ -n "$TMP" ]; then rm -rf "$TMP"; fi; }
trap cleanup EXIT
trap 'exit 130' INT TERM

profile_files() {
  # Every bash or zsh profile that exists, the fish config folder when fish is set up; else the profile of $SHELL.
  found=""
  for f in .bashrc .zshrc; do if [ -f "$home/$f" ]; then found="$found $home/$f"; fi; done
  if [ "$(uname -s)" = Darwin ] && [ -f "$home/.bash_profile" ]; then found="$found $home/.bash_profile"; fi
  if [ -z "$found" ]; then
    case "$(basename "${SHELL:-sh}")" in
      zsh) found="$home/.zshrc" ;;
      bash) if [ "$(uname -s)" = Darwin ]; then found="$home/.bash_profile"; else found="$home/.bashrc"; fi ;;
      fish) ;;
      *) found="$home/.profile" ;;
    esac
  fi
  echo "$found"
}

add_to_path() {
  if [ "${AADML_CODE_INSTALL_SKIP_PATH:-}" = 1 ]; then
    say "PATH: not changed (AADML_CODE_INSTALL_SKIP_PATH=1)"
    return 0
  fi
  changed=""
  for f in $(profile_files); do
    if [ -f "$f" ] && grep -qF "$MARKER" "$f"; then continue; fi
    # shellcheck disable=SC2016 # $PATH is written literally, for the shell that reads the profile
    printf '\nexport PATH="%s:$PATH" # %s\n' "$BIN" "$MARKER" >>"$f"
    changed="$changed $f"
  done
  if [ -d "$home/.config/fish" ] || [ "$(basename "${SHELL:-sh}")" = fish ]; then
    fish_file="$home/.config/fish/conf.d/aadml-code.fish"
    if [ ! -f "$fish_file" ]; then
      mkdir -p "$home/.config/fish/conf.d"
      # shellcheck disable=SC2016 # $PATH is written literally, for fish
      printf '# %s\nif not contains -- "%s" $PATH\n    set -gx PATH "%s" $PATH\nend\n' "$MARKER" "$BIN" "$BIN" >"$fish_file"
      changed="$changed $fish_file"
    fi
  fi
  if [ -n "$changed" ]; then say "PATH: added $BIN in$changed"; else say "PATH: $BIN is already in your shell profile"; fi
}

remove_from_path() {
  if [ "${AADML_CODE_INSTALL_SKIP_PATH:-}" = 1 ]; then
    say "PATH: not changed (AADML_CODE_INSTALL_SKIP_PATH=1)"
    return 0
  fi
  for f in "$home/.bashrc" "$home/.bash_profile" "$home/.zshrc" "$home/.profile"; do
    if [ -f "$f" ] && grep -qF "$MARKER" "$f"; then
      grep -vF "$MARKER" "$f" >"$f.aadml-tmp" || true
      cat "$f.aadml-tmp" >"$f"
      rm -f "$f.aadml-tmp"
      say "PATH: removed the line from $f"
    fi
  done
  if [ -f "$home/.config/fish/conf.d/aadml-code.fish" ]; then
    rm -f "$home/.config/fish/conf.d/aadml-code.fish"
    say "PATH: removed $home/.config/fish/conf.d/aadml-code.fish"
  fi
}

# json_field <one-line json object> <key>: the value of a string or number field (our manifest's simple shape).
json_field() { printf '%s' "$1" | sed -n "s/.*\"$2\":\"\{0,1\}\([^\",}]*\)\"\{0,1\}[,}].*/\1/p" | head -n 1; }

do_install() {
  target=$(detect_target)
  TMP=$(mktemp -d "${TMPDIR:-/tmp}/aadml-code-install.XXXXXX")
  chmod 700 "$TMP"
  fetch "$BASE/latest.json" "$TMP/latest.json"
  [ "$(size_of "$TMP/latest.json")" -le 65536 ] || fail "the release manifest is too large"
  json=$(tr -d ' \t\r\n' <"$TMP/latest.json")
  version=$(json_field "$json" version)
  printf '%s' "$version" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' || fail "the release manifest has no valid version"
  entry=$(printf '%s' "$json" | grep -o "\"$target\":{[^}]*}" | head -n 1 || true)
  [ -n "$entry" ] || fail "AADML Code $version has no build for $target"
  url=$(json_field "$entry" url)
  sum=$(json_field "$entry" sha256)
  size=$(json_field "$entry" size)
  printf '%s' "$sum" | grep -Eq '^[0-9a-f]{64}$' || fail "the release manifest has no valid SHA-256 for $target"
  printf '%s' "$size" | grep -Eq '^[1-9][0-9]{0,9}$' || fail "the release manifest has no valid size for $target"

  if [ -f "$VERSIONS/current" ] && [ "$(cat "$VERSIONS/current")" = "$version" ] && [ -f "$VERSIONS/$version/cli.cjs" ] && [ -f "$BIN/aadml-code" ]; then
    say "AADML Code $version is already installed in $ROOT; nothing to do."
    add_to_path
    return 0
  fi

  say "Downloading AADML Code $version for $target..."
  fetch "$url" "$TMP/archive.tar.gz"
  [ "$(size_of "$TMP/archive.tar.gz")" = "$size" ] || fail "the download's size is not the one in the release manifest; refused, nothing was installed"
  [ "$(sha256_of "$TMP/archive.tar.gz")" = "$sum" ] || fail "the download does not match the SHA-256 in the release manifest; refused, nothing was installed"
  say "Checked: SHA-256 $sum"

  # The archive is flat: refuse any entry with a folder, a '..' or an absolute path before unpacking.
  names=$(tar -tzf "$TMP/archive.tar.gz") || fail "the archive could not be read"
  if printf '%s\n' "$names" | grep -Eqv '^[A-Za-z0-9_][A-Za-z0-9._-]*$'; then fail "the archive holds an entry with a name that is not allowed"; fi
  for need in cli.cjs tui.mjs node aadml-code; do
    printf '%s\n' "$names" | grep -qx "$need" || fail "the archive lacks $need"
  done
  mkdir -p "$VERSIONS"
  staging=$(mktemp -d "$VERSIONS/.staging-XXXXXX")
  mkdir "$staging/files"
  tar -xzf "$TMP/archive.tar.gz" -C "$staging/files" || { rm -rf "$staging"; fail "the archive could not be unpacked"; }
  chmod 755 "$staging/files" "$staging/files/node" "$staging/files/aadml-code"
  if [ -f "$staging/files/rg" ]; then chmod 755 "$staging/files/rg"; fi
  previous=$(cat "$VERSIONS/current" 2>/dev/null || true)
  rm -rf "${VERSIONS:?}/$version"
  mv "$staging/files" "$VERSIONS/$version"
  rm -rf "$staging"

  mkdir -p "$BIN"
  cp "$VERSIONS/$version/aadml-code" "$BIN/.aadml-code.tmp.$$"
  chmod 755 "$BIN/.aadml-code.tmp.$$"
  mv -f "$BIN/.aadml-code.tmp.$$" "$BIN/aadml-code"
  printf '%s' "$version" >"$VERSIONS/.current.tmp.$$"
  mv -f "$VERSIONS/.current.tmp.$$" "$VERSIONS/current"

  # Keep this version and the previous one (rollback); remove older ones.
  for d in "$VERSIONS"/*; do
    n=$(basename "$d")
    if [ "$n" = current ] || [ "$n" = "$version" ] || [ "$n" = "$previous" ]; then continue; fi
    if printf '%s' "$n" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then rm -rf "$d"; fi
  done

  say "Installed AADML Code $version in $VERSIONS/$version"
  say "Launcher: $BIN/aadml-code"
  add_to_path
  if [ "$target" = alpine-x64 ] && [ ! -e /usr/lib/libstdc++.so.6 ] && [ ! -e /lib/libstdc++.so.6 ]; then
    say ""
    say "Note: on Alpine, AADML Code's Node.js runtime needs the C++ runtime libraries. Install them with:"
    say "  apk add libstdc++ libgcc"
  fi
  say ""
  say "To start: open a new terminal (or run: export PATH=\"$BIN:\$PATH\"), go to your project folder, and run: aadml-code"
  say "Check the install with: aadml-code doctor"
}

do_uninstall() {
  [ -d "$ROOT" ] || { say "AADML Code is not installed in $ROOT; nothing to do."; return 0; }
  remove_from_path
  rm -rf "$BIN" "$VERSIONS" "$ROOT/update-state.json"
  say "Removed $BIN and $VERSIONS. Your sign-in, settings and sessions in $ROOT were kept."
}

main() {
  action=do_install
  for a in "$@"; do
    case "$a" in
      --uninstall) action=do_uninstall ;;
      -h | --help) usage; return 0 ;;
      *) usage >&2; fail "unknown option $a" ;;
    esac
  done
  "$action"
}

main "$@"
