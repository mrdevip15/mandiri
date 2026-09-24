"""Build packages 2–5 of the CPNS numeracy diagnostic.

Package 1 is curated in diagnostik-numerasi-cpns.json. The four generated
packages keep the same ten skill bands while changing the numbers, patterns,
answer locations, and worked explanations. Run: python3 generate_numerasi_packages.py
"""

import json
import random
from pathlib import Path


TOPICS = {
    1: "Pembagian dan kepekaan bilangan",
    2: "Operasi hitung",
    3: "Pecahan dan desimal",
    4: "Persentase",
    5: "Rasio dan perbandingan",
    6: "Kecepatan, waktu, dan pekerjaan",
    7: "Aljabar sederhana",
    8: "Data dan soal cerita bertahap",
    9: "Deret angka",
    10: "Perbandingan kuantitatif",
}
COMPARE_OPTIONS = ["A lebih besar", "B lebih besar", "Sama besar", "Tidak dapat ditentukan"]


def number(value):
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).replace(".", ",")


def rupiah(value):
    return "Rp" + f"{value:,}".replace(",", ".")


def build_package(package):
    variant = package - 2
    rng = random.Random(2026 + package)
    questions = []

    def add(level, prompt, correct, alternatives, explanation):
        correct = str(correct)
        options = [correct, *map(str, alternatives)]
        if len(options) != 4 or len(set(options)) != 4:
            raise ValueError(f"Package {package}, question {len(questions) + 1}: duplicate options")
        rng.shuffle(options)
        questions.append({
            "tingkat": level,
            "kategori": TOPICS[level],
            "soal": prompt,
            "opsi": options,
            "kunci": options.index(correct),
            "pembahasan": explanation,
        })

    def add_number(level, prompt, answer, step, explanation):
        add(level, prompt, number(answer),
            [number(answer - step), number(answer + step), number(answer + 2 * step)],
            explanation)

    def compare(prompt, answer, explanation):
        add(10, prompt, answer, [option for option in COMPARE_OPTIONS if option != answer], explanation)

    # Level 1: division and estimation
    quotient = 24 + 3 * variant
    add_number(1, f"Hitung {4 * quotient} ÷ 4.", quotient, 2,
               f"{4 * quotient} ÷ 4 = {quotient}, karena 4 × {quotient} = {4 * quotient}.")
    quotient = 5 + variant
    add_number(1, f"Hitung {25 * quotient} ÷ 25.", quotient, 1,
               f"25 × {quotient} = {25 * quotient}, jadi hasilnya {quotient}.")
    quotient = 150 + 25 * variant
    add_number(1, f"Hitung {8 * quotient} ÷ 8.", quotient, 25,
               f"8 × {quotient} = {8 * quotient}, jadi hasilnya {quotient}.")
    numerator = [945, 855, 981, 819][variant]
    relation = "Lebih besar dari 100" if numerator > 900 else "Lebih kecil dari 100"
    add(1, f"Tanpa pembagian panjang, bandingkan {numerator} ÷ 9 dengan 100.", relation,
        [answer for answer in ["Lebih kecil dari 100", "Sama dengan 100", "Lebih besar dari 100", "Tidak dapat ditentukan"] if answer != relation][:3],
        f"9 × 100 = 900. Karena {numerator} {'>' if numerator > 900 else '<'} 900, hasil {numerator} ÷ 9 {relation.lower()}.")

    # Level 2: operations
    a, b, c = 56 + 8 * variant, 68 + 7 * variant, 39 + 5 * variant
    add_number(2, f"Hitung {a} + {b} − {c}.", a + b - c, 10,
               f"{a} + {b} = {a + b}; lalu {a + b} − {c} = {a + b - c}.")
    n = 14 + 3 * variant
    add_number(2, f"Hitung {n} × 25.", n * 25, 25,
               f"{n} × 25 = {n * 25}.")
    base, factor = 140 + 20 * variant, 7 + variant
    add_number(2, f"Hitung {base} − {factor} × 9.", base - factor * 9, 9,
               f"Kerjakan perkalian dahulu: {factor} × 9 = {factor * 9}. Hasilnya {base} − {factor * 9} = {base - factor * 9}.")
    dividend, multiplier = 180 + 36 * variant, 2 + variant
    answer = dividend // 6 * multiplier
    add_number(2, f"Hitung {dividend} ÷ 6 × {multiplier}.", answer, 12,
               f"Pembagian dan perkalian dikerjakan dari kiri ke kanan: {dividend} ÷ 6 = {dividend // 6}, lalu × {multiplier} = {answer}.")

    # Level 3: fractions and decimals
    whole = 90 + 30 * variant
    answer = whole * 2 // 3
    add_number(3, f"Berapa ⅔ dari {whole}?", answer, 10,
               f"{whole} ÷ 3 = {whole // 3}; dikali 2 menjadi {answer}.")
    fraction_examples = [
        ("½ + ¼", "3/4", ["2/6", "2/4", "1/4"], "½ = 2/4, maka 2/4 + 1/4 = 3/4."),
        ("¾ + ⅛", "7/8", ["4/12", "4/8", "5/8"], "¾ = 6/8, maka 6/8 + 1/8 = 7/8."),
        ("⅖ + ⅒", "1/2", ["3/15", "3/10", "2/10"], "⅖ = 4/10, maka 4/10 + 1/10 = 5/10 = 1/2."),
        ("⅓ + ⅙", "1/2", ["2/9", "2/6", "1/6"], "⅓ = 2/6, maka 2/6 + 1/6 = 3/6 = 1/2."),
    ]
    expression, answer, wrong, explanation = fraction_examples[variant]
    add(3, f"Hitung {expression}.", answer, wrong, explanation)
    decimal_examples = [("1,2", "0,3", 4), ("1,5", "0,5", 3), ("2,4", "0,6", 4), ("3,6", "0,4", 9)]
    numerator_text, divisor_text, answer = decimal_examples[variant]
    add(3, f"Hitung {numerator_text} ÷ {divisor_text}.", number(answer),
        [number(answer / 10), number(answer * 10), number(answer + 1)],
        f"{divisor_text} × {answer} = {numerator_text}, sehingga hasil pembagiannya {answer}.")
    comparisons = [
        ("0,7", "¾", "0,75", "¾"),
        ("0,8", "¾", "0,75", "0,8"),
        ("0,6", "⅗", "0,6", "Sama besar"),
        ("0,45", "½", "0,5", "½"),
    ]
    decimal, fraction, converted, answer = comparisons[variant]
    add(3, f"Manakah yang lebih besar: {decimal} atau {fraction}?", answer,
        [option for option in [decimal, fraction, "Sama besar", "Tidak dapat dibandingkan"] if option != answer],
        f"{fraction} = {converted}. Karena itu jawabannya {answer.lower()}.")

    # Level 4: percentages
    percent, whole = [(12, 250), (25, 180), (15, 300), (30, 240)][variant]
    answer = percent * whole // 100
    add_number(4, f"Berapa {percent}% dari {whole}?", answer, 5,
               f"{percent}% × {whole} = {answer}.")
    price, discount = [(150000, 20), (250000, 10), (300000, 15), (400000, 25)][variant]
    reduction = price * discount // 100
    add(4, f"Harga barang {rupiah(price)} mendapat diskon {discount}%. Berapa harga setelah diskon?",
        rupiah(price - reduction), [rupiah(reduction), rupiah(price), rupiah(price + reduction)],
        f"Diskon = {rupiah(reduction)}. Harga akhir = {rupiah(price)} − {rupiah(reduction)} = {rupiah(price - reduction)}.")
    before, after = [(60, 75), (120, 150), (50, 65), (200, 230)][variant]
    growth = (after - before) * 100 // before
    add(4, f"Suatu nilai naik dari {before} menjadi {after}. Berapa persen kenaikannya dibanding nilai awal?",
        f"{growth}%", [f"{growth - 5}%", f"{growth + 5}%", f"{growth + 100}%"],
        f"Kenaikan = {after - before}. Persentase kenaikan = {after - before} ÷ {before} × 100% = {growth}%.")
    percent, whole = [(25, 160), (30, 200), (20, 350), (60, 150)][variant]
    part = percent * whole // 100
    add(4, f"Jika {percent}% dari suatu bilangan adalah {part}, berapa bilangan tersebut?",
        str(whole), [str(part), str(whole - part), str(whole + part)],
        f"Bilangan = {part} ÷ ({percent}/100) = {whole}.")

    # Level 5: ratios
    left, right, total = [(2, 3, 75), (4, 5, 81), (5, 7, 96), (3, 4, 84)][variant]
    unit = total // (left + right)
    answer = left * unit
    add(5, f"Perbandingan banyak barang A dan B adalah {left} : {right}. Jika jumlahnya {total}, berapa barang A?",
        str(answer), [str(right * unit), str(total), str(unit)],
        f"Jumlah bagian = {left + right}; satu bagian = {total} ÷ {left + right} = {unit}. Jadi A = {left} × {unit} = {answer}.")
    machines, hours, produced, new_machines, new_hours = [
        (3, 4, 120, 5, 3), (6, 2, 120, 4, 5), (5, 4, 200, 3, 6), (4, 5, 200, 6, 3)
    ][variant]
    per_machine_hour = produced // (machines * hours)
    answer = per_machine_hour * new_machines * new_hours
    add(5, f"{machines} mesin menghasilkan {produced} komponen dalam {hours} jam. Dengan laju sama, berapa komponen dihasilkan {new_machines} mesin dalam {new_hours} jam?",
        str(answer), [str(produced), str(answer - 20), str(answer + (40 if produced == answer + 20 else 20))],
        f"Laju tiap mesin per jam = {produced} ÷ ({machines} × {hours}) = {per_machine_hour}. Hasil = {new_machines} × {new_hours} × {per_machine_hour} = {answer}.")
    scale, map_cm = [(100000, 7), (250000, 4), (50000, 8), (150000, 6)][variant]
    km = scale * map_cm // 100000
    add(5, f"Skala peta 1 : {scale:,}. Jarak pada peta {map_cm} cm. Berapa jarak sebenarnya dalam kilometer?".replace(",", "."),
        f"{km} km", [f"{number(km / 10)} km", f"{km * 10} km", f"{km + 1} km"],
        f"{map_cm} × {scale:,} cm = {scale * map_cm:,} cm = {km} km.".replace(",", "."))
    ratio_examples = [
        ("3 : 4", "2 : 5", "3 : 10", ["3 : 5", "2 : 5", "6 : 5"], "Samakan nilai B menjadi 4: A : B = 3 : 4 dan B : C = 4 : 10."),
        ("4 : 7", "7 : 9", "4 : 9", ["4 : 7", "7 : 9", "16 : 63"], "Nilai B sudah sama-sama 7, sehingga A : C = 4 : 9."),
        ("5 : 6", "3 : 4", "5 : 8", ["5 : 6", "3 : 4", "15 : 8"], "Samakan nilai B menjadi 6: B : C = 6 : 8. Jadi A : C = 5 : 8."),
        ("2 : 5", "10 : 3", "4 : 3", ["2 : 3", "2 : 5", "10 : 3"], "Samakan nilai B menjadi 10: A : B = 4 : 10 dan B : C = 10 : 3."),
    ]
    ab, bc, ac, wrong, explanation = ratio_examples[variant]
    add(5, f"Jika A : B = {ab} dan B : C = {bc}, tentukan A : C dalam bentuk paling sederhana.",
        ac, wrong, explanation + f" Jadi A : C = {ac}.")

    # Level 6: rates and work
    distance, hours = [(210, 3), (240, 4), (315, 5), (288, 4)][variant]
    speed = distance // hours
    add(6, f"Kendaraan menempuh {distance} km dalam {hours} jam. Berapa kecepatan rata-ratanya?",
        f"{speed} km/jam", [f"{speed - 10} km/jam", f"{speed + 10} km/jam", f"{speed + 20} km/jam"],
        f"Kecepatan = {distance} ÷ {hours} = {speed} km/jam.")
    speed, time_text, quarter_hours = [
        (80, "1 jam 30 menit", 6), (72, "2 jam 30 menit", 10),
        (48, "2 jam 15 menit", 9), (80, "1 jam 45 menit", 7)
    ][variant]
    distance = speed * quarter_hours // 4
    add(6, f"Kendaraan melaju {speed} km/jam selama {time_text}. Berapa jarak yang ditempuh?",
        f"{distance} km", [f"{distance - 20} km", f"{distance + 20} km", f"{speed} km"],
        f"Waktu = {number(quarter_hours / 4)} jam. Jarak = {speed} × {number(quarter_hours / 4)} = {distance} km.")
    one_worker_days, workers = [(15, 3), (18, 6), (20, 4), (24, 8)][variant]
    days = one_worker_days // workers
    add(6, f"Satu pekerja menyelesaikan pekerjaan dalam {one_worker_days} hari. Jika semua pekerja setara, berapa hari diperlukan {workers} pekerja?",
        f"{days} hari", [f"{days - 1} hari", f"{days + 1} hari", f"{one_worker_days * workers} hari"],
        f"Waktu berbanding terbalik dengan jumlah pekerja: {one_worker_days} ÷ {workers} = {days} hari.")
    a_days, b_days, together = [(4, 4, 2), (8, 8, 4), (4, 12, 3), (9, 18, 6)][variant]
    add(6, f"Pekerja A menyelesaikan pekerjaan dalam {a_days} hari dan B dalam {b_days} hari. Berapa hari jika bekerja bersama dengan laju tetap?",
        f"{together} hari", [f"{together - 1} hari", f"{together + 1} hari", f"{max(a_days, b_days)} hari"],
        f"Laju gabungan = 1/{a_days} + 1/{b_days} pekerjaan per hari. Waktu satu pekerjaan = {together} hari.")

    # Level 7: algebra
    coefficient, x, offset = [(4, 9, 5), (5, 8, 11), (6, 7, 9), (7, 6, 13)][variant]
    rhs = coefficient * x + offset
    add(7, f"Tentukan x jika {coefficient}x + {offset} = {rhs}.", str(x),
        [str(x - 2), str(x + 2), str(rhs)],
        f"{coefficient}x = {rhs} − {offset} = {coefficient * x}; jadi x = {x}.")
    coefficient, subtracted, x = [(2, 5, 8), (3, 4, 7), (4, 3, 6), (5, 2, 5)][variant]
    constant = coefficient * subtracted + x
    add(7, f"Tentukan x jika {coefficient}(x − {subtracted}) = {coefficient + 1}x − {constant}.",
        str(x), [str(x - 2), str(x + 2), str(constant)],
        f"{coefficient}x − {coefficient * subtracted} = {coefficient + 1}x − {constant}; setelah disusun, x = {x}.")
    total, multiple = [(36, 2), (40, 3), (45, 4), (56, 6)][variant]
    y = total // (multiple + 1)
    x = multiple * y
    add(7, f"Diketahui x + y = {total} dan x = {multiple}y. Tentukan x dan y.",
        f"x = {x}, y = {y}",
        [f"x = {y}, y = {x}", f"x = {total // 2}, y = {total // 2}", f"x = {total}, y = {y}"],
        f"({multiple} + 1)y = {total}, sehingga y = {y} dan x = {x}.")
    book_count, pen_count, book_price, pen_price = [
        (2, 4, 9000, 3000), (3, 2, 8000, 5000),
        (4, 3, 7000, 4000), (2, 5, 11000, 3000)
    ][variant]
    total = book_count * book_price + pen_count * pen_price
    add(7, f"{book_count} buku dan {pen_count} pulpen berharga {rupiah(total)}. Jika satu buku {rupiah(book_price)}, berapa harga satu pulpen?",
        rupiah(pen_price), [rupiah(pen_price - 1000), rupiah(pen_price + 1000), rupiah(book_price)],
        f"Harga pulpen seluruhnya = {rupiah(total)} − {rupiah(book_count * book_price)} = {rupiah(pen_count * pen_price)}. Satu pulpen = {rupiah(pen_price)}.")

    # Level 8: data and multi-step stories
    values = [(65, 75, 85, 95), (60, 70, 80, 90), (72, 78, 84, 90), (55, 65, 75, 85)][variant]
    average = sum(values) / 4
    add(8, f"Nilai tiga peserta adalah {values[0]}, {values[1]}, dan {values[2]}. Jika rata-rata empat peserta {number(average)}, berapa nilai peserta keempat?",
        str(values[3]), [str(values[3] - 5), str(values[3] + 5), number(average)],
        f"Jumlah empat nilai = 4 × {number(average)} = {sum(values)}. Kurangi jumlah tiga nilai {sum(values[:3])}; hasilnya {values[3]}.")
    data, median, wrong = [
        ([8, 2, 11, 5, 7], 7, [5, 8, 9]),
        ([14, 9, 3, 12, 7], 9, [7, 12, 11]),
        ([16, 4, 10, 13, 8], 10, [8, 13, 12]),
        ([21, 11, 17, 13, 19], 17, [13, 19, 15]),
    ][variant]
    add(8, f"Tentukan median dari data {', '.join(map(str, data))}.", str(median), list(map(str, wrong)),
        f"Setelah diurutkan: {', '.join(map(str, sorted(data)))}. Nilai tengah adalah {median}.")
    stock, morning, afternoon, wrong = [
        (300, 10, 20, [270, 210, 240]),
        (400, 25, 10, [300, 260, 360]),
        (250, 20, 25, [200, 175, 125]),
        (500, 30, 20, [350, 250, 400]),
    ][variant]
    after_morning = stock * (100 - morning) // 100
    remaining = after_morning * (100 - afternoon) // 100
    add(8, f"Toko memiliki {stock} buku. Pagi {morning}% dari seluruh buku terjual. Siang {afternoon}% dari sisa buku terjual. Berapa buku masih ada?",
        str(remaining), list(map(str, wrong)),
        f"Setelah pagi tersisa {after_morning}. Siang terjual {afternoon}% × {after_morning} = {after_morning - remaining}; sisa {remaining} buku.")
    leg_distance = 12 + 6 * variant
    slow_speed = 6 + 3 * variant
    fast_speed = slow_speed * 2
    average_speed = 4 * slow_speed // 3
    add(8, f"Pelari menempuh {leg_distance} km pertama dengan {slow_speed} km/jam dan {leg_distance} km berikutnya dengan {fast_speed} km/jam. Berapa kecepatan rata-rata seluruh perjalanan?",
        f"{average_speed} km/jam",
        [f"{slow_speed} km/jam", f"{(slow_speed + fast_speed) // 2} km/jam", f"{fast_speed} km/jam"],
        f"Waktu = {leg_distance}/{slow_speed} + {leg_distance}/{fast_speed} = 2 + 1 = 3 jam. Jarak = {2 * leg_distance} km, sehingga rata-rata = {average_speed} km/jam.")

    # Level 9: number patterns
    first, factor = [(4, 2), (2, 3), (3, 4), (1, 5)][variant]
    sequence = [first * factor ** i for i in range(4)]
    answer = sequence[-1] * factor
    add(9, f"Tentukan angka berikutnya: {', '.join(map(str, sequence))}, ...", str(answer),
        [str(sequence[-1] + factor), str(answer + factor), str(answer * factor)],
        f"Setiap suku dikali {factor}; jadi {sequence[-1]} × {factor} = {answer}.")
    start, increments = [
        (1, [2, 4, 6, 8, 10]), (3, [4, 6, 8, 10, 12]),
        (4, [5, 7, 9, 11, 13]), (6, [3, 6, 9, 12, 15]),
    ][variant]
    sequence = [start]
    for increment in increments[:4]:
        sequence.append(sequence[-1] + increment)
    answer = sequence[-1] + increments[4]
    add(9, f"Tentukan angka berikutnya: {', '.join(map(str, sequence))}, ...", str(answer),
        [str(answer - 2), str(answer + 2), str(answer + increments[3])],
        f"Selisihnya {', '.join(map(str, increments))}. Jadi {sequence[-1]} + {increments[4]} = {answer}.")
    sequence, factor = [
        ([64, 32, 16, 8], 2), ([256, 64, 16, 4], 4),
        ([625, 125, 25, 5], 5), ([729, 243, 81, 27], 3),
    ][variant]
    answer = sequence[-1] // factor
    add(9, f"Tentukan angka berikutnya: {', '.join(map(str, sequence))}, ...", str(answer),
        ["0", str(answer * factor), str(answer + factor)],
        f"Setiap suku dibagi {factor}; jadi {sequence[-1]} ÷ {factor} = {answer}.")
    first, multiply, plus = [(3, 3, 2), (4, 2, 5), (5, 4, 3), (2, 5, 4)][variant]
    sequence = [first]
    for index in range(5):
        sequence.append(sequence[-1] * multiply if index % 2 == 0 else sequence[-1] + plus)
    answer = sequence[-1] + plus
    add(9, f"Tentukan angka berikutnya: {', '.join(map(str, sequence))}, ...", str(answer),
        [str(sequence[-1] * multiply), str(sequence[-1] + plus * multiply), str(sequence[-1] - plus)],
        f"Pola bergantian × {multiply}, lalu + {plus}. Sesudah {sequence[-1]}, hasil berikutnya {sequence[-1]} + {plus} = {answer}.")

    # Level 10: quantitative comparison
    p, whole, numerator, denominator, other = [
        (25, 320, 1, 5, 350), (20, 300, 1, 4, 280),
        (30, 200, 3, 10, 200), (15, 400, 1, 5, 250),
    ][variant]
    a = p * whole // 100
    b = numerator * other // denominator
    relation = COMPARE_OPTIONS[0] if a > b else (COMPARE_OPTIONS[1] if b > a else COMPARE_OPTIONS[2])
    compare(f"Bandingkan A = {p}% dari {whole} dan B = {numerator}/{denominator} dari {other}.",
            relation, f"A = {a} dan B = {b}; jadi {relation.lower()}.")
    top, bottom, divisor_bottom, square_root, relation = [
        (3, 4, 8, 49, "B lebih besar"),
        (2, 5, 10, 16, "Sama besar"),
        (3, 5, 10, 25, "A lebih besar"),
        (4, 5, 10, 81, "B lebih besar"),
    ][variant]
    a = top * divisor_bottom // bottom
    b = int(square_root ** 0.5)
    compare(f"Bandingkan A = ({top}/{bottom}) ÷ (1/{divisor_bottom}) dan B = √{square_root}.",
            relation, f"A = ({top}/{bottom}) × {divisor_bottom} = {a} dan B = {b}; jadi {relation.lower()}.")
    conditions = [
        ("0 < x < 1", "x³", "x²", "B lebih besar", "Jika 0 < x < 1, setiap perkalian dengan x memperkecil nilai: x³ < x²."),
        ("x > 1", "x²", "x", "A lebih besar", "Jika x > 1, maka x² > x."),
        ("x < 0", "x²", "x", "A lebih besar", "Kuadrat bilangan negatif positif, sehingga x² > x."),
        ("x > 0", "x²", "x", "Tidak dapat ditentukan", "Jika 0 < x < 1 maka x² < x; jika x = 1 sama; jika x > 1 maka x² > x."),
    ]
    condition, a_text, b_text, relation, explanation = conditions[variant]
    compare(f"Diketahui {condition}. Bandingkan A = {a_text} dan B = {b_text}.", relation, explanation)
    total = [10, 14, 16, 20][variant]
    maximum = (total // 2) ** 2
    compare(f"Diketahui x > 0, y > 0, dan x + y = {total}. Bandingkan A = xy dan B = {maximum}.",
            "Tidak dapat ditentukan",
            f"Jika x = y = {total // 2}, A = {maximum} dan sama dengan B. Jika x = 1 dan y = {total - 1}, A = {total - 1} dan B lebih besar. Hubungan tidak tetap.")

    if len(questions) != 40 or [q["tingkat"] for q in questions] != [level for level in range(1, 11) for _ in range(4)]:
        raise ValueError(f"Package {package} does not have 4 questions per level")
    return questions


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    for package in range(2, 6):
        path = root / f"diagnostik-numerasi-cpns-{package}.json"
        path.write_text(json.dumps(build_package(package), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote {path.name}")
