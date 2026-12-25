#!/usr/bin/env python3
"""
Снимает «практические замки» в SCORM-пакете практикума «Тело знает всё».

Зачем (09.12.2026): курс собирался под тариф «Практик» (25 000 ₽) с занятиями
куратора. После каждого раздела стоит блок «Впереди вас ждет практическое
занятие. На нем вы получите код…» с полем ввода. В практикуме за 5 000 ₽
живых занятий нет, поэтому ученица дошла до конца раздела 1 и застряла
(тикет ученицы, лид 168, 09.12).

Что делает (пакет редактора, defaultData.js → compressedData = base64(zlib(JSON))):
  1. В каждом блоке «Финал раздела» меняет текст на «Раздел пройден… введите
     слово «<код>»» (код берётся из самого блока). Механика зачёта и прогресс
     учеников не меняются.
  2. Убирает шаблонную заглушку из подсказки при неверном ответе.
  3. На обложке заменяет обещания «занятие с куратором ×6 / с автором ×2,
     длительность 2 месяца» на фактический формат: видеоуроки в своём темпе,
     ИИ-помощник, доступ 3 месяца. Слово «диагностика» убирается.

Запуск на сервере (сначала без --apply — покажет изменения):
  python3 scripts/scorm-unlock-section-gates.py public/uploads/scorm/courses-course-avaterra-praktik/v3
  python3 scripts/scorm-unlock-section-gates.py <каталог пакета> --apply
Перед записью кладёт копию defaultData.js.bak-<время> рядом. Повторный запуск
ничего не меняет.
"""
import base64
import json
import shutil
import sys
import time
import zlib

GATE_SECTION = "Финал раздела"
OLD_MARK = "пробы продолжить"
FAIL_TEXT = "Проверьте слово: оно написано выше, над полем ввода."
COVER_MARK = "с куратором"


def gate_text(code: str) -> list:
    return [
        {"type": "heading2", "children": [{"text": "Поздравляем! Раздел пройден."}]},
        {"type": "elementDefault", "children": [{"text": ""}]},
        {
            "type": "elementDefault",
            "children": [
                {"text": "Чтобы открыть следующий раздел, введите в поле ниже слово "},
                {"bold": True, "text": f"«{code}»"},
                {"text": " и нажмите «Отправить»."},
            ],
        },
    ]


def cover_items(color: str) -> list:
    texts = [
        "Мышечное тестирование и алгоритм работы по снятию напряжения.",
        "Видеоуроки, тексты и практики — 6 модулей, занятия в своём темпе.",
        "Вопросы по урокам — ИИ-помощнику в личном кабинете и в поддержку школы.",
        "Доступ на 3 месяца.",
    ]
    return [{"type": "listItem", "children": [{"text": t, "color": color}]} for t in texts]


def find_lists(node):
    if isinstance(node, dict):
        if node.get("type") == "bulletedList":
            yield node
        for v in node.values():
            yield from find_lists(v)
    elif isinstance(node, list):
        for v in node:
            yield from find_lists(v)


def patch(data: dict) -> list:
    log = []
    project = data["projects"]["default"]["project"]
    for section in project["sections"]:
        for block in section.get("blocks", []):
            els = block.get("elements", {})
            dump = json.dumps(els, ensure_ascii=False)
            if section.get("name", "").startswith(GATE_SECTION):
                code = None
                for el in els.values():
                    if el.get("type") == "testKeyboardInput":
                        code = el["value"]["items"][0]["label"]
                        fb = el["value"].get("generalFeedback", {})
                        if fb.get("fail") and FAIL_TEXT not in json.dumps(fb["fail"], ensure_ascii=False):
                            fb["fail"] = [{"type": "elementDefault", "children": [{"text": FAIL_TEXT}]}]
                if code and OLD_MARK in dump:
                    for el in els.values():
                        if el.get("type") == "richText" and OLD_MARK in json.dumps(el, ensure_ascii=False):
                            el["value"] = gate_text(code)
                            log.append(f"замок → код «{code}» (блок {block['uuid']})")
            if COVER_MARK in dump:
                for lst in find_lists(els):
                    if COVER_MARK in json.dumps(lst, ensure_ascii=False):
                        color = "var(--brand-primaryTextColor)"
                        lst["children"] = cover_items(color)
                        log.append(f"обложка: формат курса обновлён (блок {block['uuid']})")
    return log


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    pkg = sys.argv[1].rstrip("/")
    apply = "--apply" in sys.argv
    path = f"{pkg}/defaultData.js"
    src = open(path, encoding="utf-8").read()
    head, body = src[: src.index("{")], src[src.index("{") :].rstrip()
    tail = ";" if body.endswith(";") else ""
    outer = json.loads(body.rstrip(";"))
    raw = zlib.decompress(base64.b64decode(outer["compressedData"])).decode("utf-8")
    data = json.loads(raw)
    if json.dumps(data, ensure_ascii=False, separators=(",", ":")) != raw:
        print("Внимание: JSON не сериализуется побайтно — прерываю, нужен ручной разбор.")
        return 1
    log = patch(data)
    if not log:
        print("Изменений нет (пакет уже исправлен или другой формат).")
        return 0
    print("\n".join(log))
    if not apply:
        print("\nСухой прогон. Для записи добавьте --apply.")
        return 0
    new_raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    outer["compressedData"] = base64.b64encode(zlib.compress(new_raw.encode("utf-8"), 9)).decode("ascii")
    backup = f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(path, backup)
    # Формат внешнего файла сохраняем: отступ 2, кириллица как есть.
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + json.dumps(outer, ensure_ascii=False, indent=2) + tail)
    print(f"\nЗаписано. Копия: {backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
