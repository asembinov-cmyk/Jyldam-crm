#!/usr/bin/env bash
# Контроль размера автоматически загружаемых инструкций Claude Code.
# Молчит, если всё в норме; при нарушении печатает предупреждение и выходит с кодом 1.
cd "$(dirname "$0")/.." || exit 0
LIMIT=100
fail=0
warn() { echo "CONTEXT-SIZE: $*"; fail=1; }
for f in CLAUDE.md CLAUDE.local.md .claude/CLAUDE.md; do
  [ -f "$f" ] || continue
  n=$(wc -l < "$f")
  [ "$n" -le "$LIMIT" ] || warn "$f содержит $n строк (лимит $LIMIT). Сократите его, подробности перенесите в docs/."
  grep -qE '^@[^ ]' "$f" && warn "$f содержит @-импорт — импорты документации запрещены."
done
if [ -d .claude/rules ]; then
  n=$(cat .claude/rules/*.md 2>/dev/null | wc -l)
  [ "$n" -le "$LIMIT" ] || warn ".claude/rules/ содержит $n строк (лимит $LIMIT)."
fi
f=docs/ai/CURRENT_STATE.md
if [ -f "$f" ]; then
  n=$(wc -l < "$f")
  [ "$n" -le "$LIMIT" ] || warn "$f содержит $n строк (лимит $LIMIT). Завершённое перенесите в docs/ai/modules/."
fi
extra=$(find . -mindepth 2 -maxdepth 4 -name 'CLAUDE.md' -not -path './.git/*' -not -path './.claude/*' 2>/dev/null)
[ -z "$extra" ] || warn "найдены вложенные CLAUDE.md: $extra"
exit $fail
