"""Read one explicitly entitled file using a user-provisioned OpenSSH profile."""

from pathlib import Path, PurePosixPath
import os
import re
import subprocess

from nse_eod_ca import require


def fetch_asset(profile, remote, expected_name, directory, max_bytes, *, timeout=75):
    config = Path(os.environ.get("IMPLIEDBY_NSE_SSH_CONFIG", "")).expanduser()
    require(config.is_absolute() and config.is_file(), "Set IMPLIEDBY_NSE_SSH_CONFIG to your absolute OpenSSH config path")
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}", profile), "Invalid SFTP host alias")
    require(re.fullmatch(r"/[A-Za-z0-9_./-]+", remote) and ".." not in remote.split("/") and
            PurePosixPath(remote).name == expected_name, "Use a provisioned absolute path to the exact expected file")
    target = directory / expected_name
    require(not target.exists(), "Duplicate delivery name")
    cmd = ["sftp", "-F", str(config), "-b", "-", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
           "-oIdentitiesOnly=yes", "-oConnectTimeout=12", "-oServerAliveInterval=10",
           "-oServerAliveCountMax=2", profile]
    try:
        result = subprocess.run(cmd, input=f'get "{remote}" "{target.name}"\n', cwd=directory,
                                text=True, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise ValueError("Timed out reading the entitled SFTP file") from None
    require(result.returncode == 0 and target.is_file(), "Could not read the entitled SFTP file; check host keys, access and path")
    require(0 < target.stat().st_size <= max_bytes, "Delivered file is empty or exceeds the supported size")
    return target
