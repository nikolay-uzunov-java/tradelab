"""Read synthetic Chromium download bytes without interpreting numeric or formula cells."""
import csv
import io
import json
import sys

source = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8-sig", newline="")
reader = csv.reader(source, dialect="excel", delimiter=sys.argv[1], strict=True)
header = next(reader)
if not header or not all(header) or len(set(header)) != len(header):
    raise ValueError("Invalid CSV header")

rows = []
for fields in reader:
    if len(fields) != len(header):
        raise ValueError("Unexpected field count")
    rows.append(dict(zip(header, fields)))

json.dump(rows, sys.stdout, ensure_ascii=True)
