from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
from collections import defaultdict

ADJ_ENDINGS = ("ый", "ий", "ой", "ая", "яя", "ое", "ее", "ые", "ие")


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip().lower().replace("ё", "е"))


def is_adj(word: str) -> bool:
    return len(word) > 3 and word.endswith(ADJ_ENDINGS)


def swapped(name: str) -> str | None:
    """«филе куриное» <-> «куриное филе»: только для двух слов, одно из которых прилагательное."""
    words = name.split()
    if len(words) == 2 and (is_adj(words[0]) != is_adj(words[1])):
        return f"{words[1]} {words[0]}"
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", default="ingredient-catalog.json")
    ap.add_argument("--extra", default="extra_aliases.csv")
    ap.add_argument("--exclude", default="exclude.txt")
    ap.add_argument("--out-dict", default="dictionary.csv")
    ap.add_argument("--out-aliases", default="aliases.csv")
    ap.add_argument("--report", default="build_report.txt")
    args = ap.parse_args()

    report: list[str] = []
    catalog = json.load(open(args.catalog, encoding="utf-8"))
    if isinstance(catalog, dict):
        catalog = catalog["ingredients"]

    excluded_cfg = set()
    try:
        for line in open(args.exclude, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#"):
                excluded_cfg.add(norm(line))
    except FileNotFoundError:
        report.append(f"[!] {args.exclude} не найден, ничего не исключаю")

    # ---- названия
    names: dict[str, str] = {}          # id -> name
    by_name: dict[str, str] = {}        # name -> id
    excluded_found = set()
    for e in catalog:
        i, name = str(e["id"]).strip(), norm(e.get("normalized_name") or e["name"])
        if i in names:
            raise SystemExit(f"Повторяется id {i} в каталоге")
        if name in excluded_cfg:
            excluded_found.add(name)
            continue
        if name in by_name:
            report.append(f"[дубль названия] «{name}»: {by_name[name]} и {i} — оставлен первый")
            continue
        names[i], by_name[name] = name, i
    for n in sorted(excluded_cfg - excluded_found):
        report.append(f"[exclude] «{n}» нет в каталоге")

    # ---- синонимы: каталог > extra_aliases > автоматическая перестановка слов
    aliases: dict[str, str] = {}

    def add(alias: str, i: str, source: str, quiet: bool = False):
        alias = norm(alias)
        if not alias or alias == names[i]:
            return
        if alias in by_name and by_name[alias] != i:
            if not quiet:
                report.append(f"[конфликт] {source}: «{alias}» — это название другого ингредиента ({by_name[alias]}), пропущен")
            return
        if alias in aliases and aliases[alias] != i:
            if not quiet:
                report.append(f"[конфликт] {source}: «{alias}» уже ведёт на «{names[aliases[alias]]}», пропущен")
            return
        aliases[alias] = i

    for e in catalog:
        i = str(e["id"]).strip()
        if i in names:
            for a in e.get("aliases") or []:
                add(a, i, "каталог")

    try:
        with open(args.extra, encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                target = norm(row["name"])
                if target not in by_name:
                    report.append(f"[extra] «{row['alias']}» -> «{target}»: такого ингредиента нет в каталоге (или он исключён)")
                    continue
                add(row["alias"], by_name[target], "extra_aliases")
    except FileNotFoundError:
        report.append(f"[!] {args.extra} не найден")

    for i, name in names.items():
        s = swapped(name)
        if s:
            add(s, i, "перестановка", quiet=True)

    # ---- подозрения на дубли: одинаковый набор слов в разном порядке
    bag = defaultdict(list)
    for i, name in names.items():
        bag[" ".join(sorted(name.replace("-", " ").split()))].append(name)
    for group in bag.values():
        if len(group) > 1:
            report.append(f"[возможный дубль] {' / '.join(sorted(group))}")

    # ---- запись
    with open(args.out_dict, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "name"])
        for i, name in sorted(names.items(), key=lambda x: x[1]):
            w.writerow([i, name])
    with open(args.out_aliases, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["alias", "id"])
        for alias, i in sorted(aliases.items()):
            w.writerow([alias, i])

    version = hashlib.sha256(open(args.catalog, "rb").read()).hexdigest()
    with open(os.path.join(os.path.dirname(os.path.abspath(args.out_dict)), "catalog_version.txt"), "w", encoding="utf-8") as f:
        f.write(version + "\n")

    summary = (f"Каталог: {len(catalog)} записей; в словаре: {len(names)}; "
               f"исключено: {len(excluded_found)}; синонимов: {len(aliases)}; версия каталога: {version[:12]}…")
    with open(args.report, "w", encoding="utf-8") as f:
        f.write(summary + "\n\n" + "\n".join(report) + "\n")
    print(summary)
    print(f"Замечаний: {len(report)} — см. {args.report}")


if __name__ == "__main__":
    main()
