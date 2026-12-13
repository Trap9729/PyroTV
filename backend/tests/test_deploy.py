import shutil
import subprocess
from pathlib import Path

import pytest

RULES = Path(__file__).resolve().parents[2] / "deploy" / "99-pyrotv-usb.rules"


def test_fat_sticks_are_mounted_with_utf8_filenames():
    # Without it å, ä, ö and "｜" in filenames are garbled and never match the catalogue.
    (rule,) = [l for l in RULES.read_text(encoding="utf-8").splitlines()
               if l.startswith("ACTION") and '"vfat"' in l]
    options = rule.split("--options=")[1].split()[0].split(",")
    assert "utf8" in options


INSTALL = RULES.with_name("install.sh")


def test_app_only_update_knows_the_users_group(tmp_path):
    # update.sh runs --app-only; an empty APP_GID writes "gid=," and no stick ever mounts.
    body = INSTALL.read_text(encoding="utf-8").rstrip()
    assert body.endswith('main "$@"')
    stubs = """
preflight() { :; }
id() { case "$1" in -u) echo 1001 ;; -g) echo 1002 ;; *) return 0 ;; esac; }
install_app() { :; }
setup_env_file() { :; }
install_unit() { :; }
install_system_config() { echo "ids=$APP_UID:$APP_GID"; }
setup_session() { :; }
start_backend() { :; }
summary() { :; }
main --app-only
"""
    script = body.removesuffix('main "$@"') + stubs
    (tmp_path / "run.sh").write_bytes(script.encode("utf-8"))
    bash = shutil.which("bash")
    if bash is None:
        pytest.skip("needs bash")
    out = subprocess.run([bash, "run.sh"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert "ids=1001:1002" in out.stdout, out.stdout + out.stderr
