from pathlib import Path

RULES = Path(__file__).resolve().parents[2] / "deploy" / "99-pyrotv-usb.rules"


def test_fat_sticks_are_mounted_with_utf8_filenames():
    # Without it å, ä, ö and "｜" in filenames are garbled and never match the catalogue.
    (rule,) = [l for l in RULES.read_text(encoding="utf-8").splitlines()
               if l.startswith("ACTION") and '"vfat"' in l]
    options = rule.split("--options=")[1].split()[0].split(",")
    assert "utf8" in options
