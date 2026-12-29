"""Local comparison of two controlled PC trials. No endpoint access or installation."""
import argparse
import json
import sys
from pathlib import Path

GATES = {
    "license": "лицензия",
    "telemetry": "состав телеметрии",
    "consent": "согласие участников",
    "isolated": "изолированные тестовые ПК",
    "synthetic_only": "только безопасные вымышленные примеры",
    "compatible": "совместимость со штатной защитой",
    "separate_runs": "раздельные прогоны на одинаковом оборудовании",
    "rollback_plan": "план возврата",
}
CHECKS = {"install": "установка", "update": "обновление", "restore": "возврат к прежней защите"}
COSTS = "workstations spares pilot_seat_kop renewal_seat_kop renewal_months setup_min hourly_kop"
LIMITS = ("min_files max_p95_increase_ms max_false_per_10000 max_cpu_increase_pp "
          "max_support_increase_min min_controls_detected max_pilot_kop")
RUN = "files cpu_pct support_min controls_detected"


def require(ok, where):
    if not ok:
        raise ValueError("Проверьте поле " + where)


def keys(obj, expected, name):
    require(type(obj) is dict and obj.keys() == set(expected), name)


def number(value, name, lo=0, hi=10**12):
    require(type(value) is int and lo <= value <= hi, name)
    return value


def validate_group(obj, names, label):
    keys(obj, names.split(), label)
    for name in obj:
        number(obj[name], label + "." + name)


def gates(obj, labels, name):
    keys(obj, labels, name)
    for key in labels:
        require(type(obj[key]) is bool, name + "." + key)
    return [labels[key] for key in labels if not obj[key]]


def trial(run, name, controls):
    keys(run, RUN.split(), name)
    number(run["cpu_pct"], name + ".cpu_pct", 0, 100)
    number(run["controls_detected"], name + ".controls_detected", 0, controls)
    number(run["support_min"], name + ".support_min")
    files = run["files"]
    require(type(files) is list and 1 <= len(files) <= 20000, name + ".files")
    times = {}
    false = 0
    for row in files:
        require(type(row) is list and len(row) == 3, name + ".files[]")
        index, ms, alert = row
        number(index, "номер примера", 1, 20000)
        require(index not in times, "повтор номера примера")
        times[index] = number(ms, "время открытия", 0, 86400000)
        require(type(alert) is bool, "ложное срабатывание")
        false += int(alert)
    # Nearest rank, including small samples. Apply thresholds before rounding.
    p95 = sorted(times.values())[(95 * len(files) - 1) // 100]
    return times.keys(), {"p95_ms": p95, "false": false, "cpu_pct": run["cpu_pct"],
                          "support_min": run["support_min"], "detected": run["controls_detected"]}


def evaluate(data):
    keys(data, "approvals checks costs limits controls baseline candidate".split(), "входной документ")
    missing = gates(data["approvals"], GATES, "approvals")
    unchecked = gates(data["checks"], CHECKS, "checks")
    costs, limits = data["costs"], data["limits"]
    validate_group(costs, COSTS, "costs")
    validate_group(limits, LIMITS, "limits")
    number(costs["workstations"], "workstations", 1, 1000000)
    number(costs["spares"], "spares", 0, 1000000)
    number(costs["renewal_months"], "renewal_months", 1, 120)
    number(limits["max_false_per_10000"], "max_false_per_10000", 0, 10000)
    number(limits["min_files"], "min_files", 1, 20000)
    controls = number(data["controls"], "controls", 1, 100000)
    number(limits["min_controls_detected"], "min_controls_detected", 1, controls)
    ids, base = trial(data["baseline"], "baseline", controls)
    paired, new = trial(data["candidate"], "candidate", controls)
    require(ids == paired, "наборы безопасных примеров должны совпадать")
    seats = costs["workstations"] + costs["spares"]
    labor = (costs["hourly_kop"] * (costs["setup_min"] + new["support_min"]) + 30) // 60
    licenses = seats * costs["pilot_seat_kop"]
    total = licenses + labor
    renewal = seats * costs["renewal_seat_kop"]
    diff = {k: new[k] - base[k] for k in base}
    checks = [
        (len(ids) < limits["min_files"], "мало безопасных примеров"),
        (diff["p95_ms"] > limits["max_p95_increase_ms"], "рост задержки p95"),
        (new["false"] * 10000 > limits["max_false_per_10000"] * len(ids), "доля ложных тревог"),
        (diff["cpu_pct"] > limits["max_cpu_increase_pp"], "рост нагрузки ЦП"),
        (diff["support_min"] > limits["max_support_increase_min"], "затраты времени поддержки"),
        (new["detected"] < limits["min_controls_detected"] or diff["detected"] < 0,
         "не подтверждено требуемое число контрольных сигналов"),
        (total > limits["max_pilot_kop"], "превышен бюджет"),
    ]
    reasons = (["Не согласовано или не подтверждено — " + x for x in missing + unchecked]
               + [reason for failed, reason in checks if failed])
    return {"status": "hold" if reasons else "review", "reasons": reasons, "files": len(ids),
            "controls": controls, "baseline": base, "candidate": new, "delta": diff,
            "seats": seats, "licenses_kop": licenses, "labor_kop": labor, "pilot_kop": total,
            "renewal_kop": renewal, "renewal_months": costs["renewal_months"]}


def rub(kop):
    whole = f"{kop // 100:,}".replace(",", " ")
    return f"{whole},{kop % 100:02} ₽"


def report(result):
    print("Приостановить" if result["reasons"] else "Передать на ручное рассмотрение")
    for reason in result["reasons"]:
        print(" •", reason)
    print(f"Сравнение на {result['files']} безопасных примерах и {result['controls']} контрольных сигналах")
    for key, label in [("baseline", "Штатная защита"), ("candidate", "Пилот Malwarebytes")]:
        row = result[key]
        print(f"{label} — p95 {row['p95_ms']} мс, ЦП {row['cpu_pct']}%, "
              f"ложных тревог {row['false']} ({100*row['false']/result['files']:.2f}%), "
              f"контрольных сигналов {row['detected']}, поддержка {row['support_min']} мин")
    print(f"Пилот для {result['seats']} ПК — {rub(result['pilot_kop'])}")
    print(f"Лицензии {rub(result['licenses_kop'])}, трудозатраты {rub(result['labor_kop'])}")
    print(f"Продление отдельно за {result['renewal_months']} мес. — {rub(result['renewal_kop'])}")
    print("Расчёт основан на введённых данных. Полнота обнаружения вредоносных программ не измерялась.")


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "повтор ключа JSON")
    return result


def main():
    parser = argparse.ArgumentParser(description="Сравнить локальные результаты пилота на тестовых ПК")
    parser.add_argument("input", type=Path, help="Локальная обезличенная выгрузка JSON")
    parser.add_argument("--json", action="store_true", help="Результат в JSON")
    args = parser.parse_args()
    try:
        require(args.input.is_file(), "путь к обычному файлу")
        with args.input.open("rb") as source:
            raw = source.read(2_000_001)
        require(len(raw) <= 2_000_000, "размер до 2 МБ")
        data = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique)
        result = evaluate(data)
    except (OSError, ValueError, RecursionError) as exc:
        msg = str(exc) if type(exc) is ValueError and str(exc).startswith("Проверьте поле ") else "Ошибка чтения JSON"
        print(msg, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        report(result)
    return int(result["status"] == "hold")


if __name__ == "__main__":
    sys.exit(main())
