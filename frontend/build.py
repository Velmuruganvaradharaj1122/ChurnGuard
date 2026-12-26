"""Bundles and minifies frontend/js/*.js into frontend/dist/app.min.js."""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
JS_DIR = ROOT / "js"
OUT_DIR = ROOT / "dist"
OUT_FILE = OUT_DIR / "app.min.js"

PAGES = ["studio", "batch", "insights", "watchlist", "guide"]
IMPORT_RE = re.compile(r"^\s*import\s*\{[\s\S]*?\}\s*from\s*[\"'][^\"']+[\"'];?\s*", re.MULTILINE)
EXPORT_RE = re.compile(r"^(\s*)export\s+(?=(?:const|let|var|async\s+function|function)\b)", re.MULTILINE)


def strip_comments_and_compact(src: str) -> str:
    """State-machine comment stripper and safe whitespace compactor."""
    out = []
    i = 0
    n = len(src)
    in_quote = None
    in_line_comment = False
    in_block_comment = False

    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""

        if in_line_comment:
            if ch == "\n":
                in_line_comment = False
                out.append("\n")
            i += 1
            continue

        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
            else:
                i += 1
            continue

        if in_quote:
            out.append(ch)
            if ch == "\\" and nxt:
                out.append(nxt)
                i += 2
                continue
            if ch == in_quote:
                in_quote = None
            i += 1
            continue

        if ch in ("'", '"', "`"):
            in_quote = ch
            out.append(ch)
            i += 1
            continue

        if ch == "/" and nxt == "/":
            # Avoid stripping protocol URLs inside code (already handled by quotes above)
            # and keep simple regex safety: only treat // as comment if not preceded by backslash
            prev = src[i - 1] if i > 0 else ""
            if prev != "\\":
                in_line_comment = True
                i += 2
                continue

        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue

        out.append(ch)
        i += 1

    # Collapse blank lines and leading/trailing spaces per line (preserves template literals inside quotes)
    lines = []
    in_tpl = False
    for line in "".join(out).splitlines():
        if in_tpl:
            lines.append(line)
        else:
            s = line.strip()
            if s:
                lines.append(s)
        # Track unescaped backticks crudely across lines
        escaped = False
        for c in line:
            if escaped:
                escaped = False
                continue
            if c == "\\":
                escaped = True
                continue
            if c == "`":
                in_tpl = not in_tpl

    return "\n".join(lines)


def main():
    shared = (JS_DIR / "shared.js").read_text(encoding="utf-8")
    shared = EXPORT_RE.sub(r"\1", shared)

    chunks = [shared]
    for page in PAGES:
        src = (JS_DIR / f"{page}.js").read_text(encoding="utf-8")
        src = IMPORT_RE.sub("", src)
        chunks.append(f'if(document.body.dataset.page==="{page}"){{(()=>{{{src}\n}})();}}')

    bundle = strip_comments_and_compact("\n".join(chunks))
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(bundle, encoding="utf-8")

    # Verify generated bundle strictly with Node
    check = subprocess.run(
        ["node", "--check", str(OUT_FILE)],
        capture_output=True,
        text=True,
    )
    if check.returncode != 0:
        raise SystemExit(f"Bundle syntax check failed:\n{check.stderr}")

    raw_bytes = sum((JS_DIR / f"{p}.js").stat().st_size for p in ["shared"] + PAGES)
    print(f"Built {OUT_FILE.name}: {raw_bytes} -> {OUT_FILE.stat().st_size} bytes")


if __name__ == "__main__":
    main()
