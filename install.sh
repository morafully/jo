#!/bin/sh
# Installs Jo from this folder and opens it: ./install.sh (or sh install.sh). The service runs from here, so keep
# the folder where it is; moved or deleted, run install.sh again from where it ends up.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cd "$here"
fail() {
  printf 'Jo 没装上：%s\n' "$1" >&2
  exit 1
}

[ "$(uname -s)" = Darwin ] || fail '只支持 macOS'

# Jo.app is built with the Swift of the Command Line Tools; their installer is a dialog of its own.
if ! xcrun --find swiftc >/dev/null 2>&1; then
  xcode-select --install >/dev/null 2>&1 || true
  fail '先装 Xcode 命令行工具（安装窗口已弹出），装好后重新运行 install.sh'
fi

# Node 22+: Homebrew's when there is none; an older one belongs to whatever manages it (nvm, asdf, brew pins).
if ! command -v node >/dev/null 2>&1; then
  command -v brew >/dev/null 2>&1 || fail '需要 Node 22 以上：从 https://nodejs.org 装好后重新运行 install.sh'
  echo '安装 Node（Homebrew）…'
  brew install node
fi
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || fail "Node 是 $(node -v)，需要 22 以上：升级后重新运行 install.sh"

# herdr-core holds the terminals. Jo looks for hc in ~/.local/bin, where its installer puts it.
if [ ! -x "$HOME/.local/bin/hc" ]; then
  echo '安装 herdr-core…'
  curl -fsSL https://releases.herdr.dev/core/install.sh | sh
fi

echo '安装依赖…'
npm ci --no-audit --no-fund
node bin/jo.js install
node bin/jo.js open

case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) echo "jo 命令在 ~/.local/bin，它还不在 PATH 里：echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc" ;;
esac
echo "装在 ${here}，别挪动或删除这个文件夹"
