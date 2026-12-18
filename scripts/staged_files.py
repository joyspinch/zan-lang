"""Batch reads of staged and baseline files shared by the pre-commit checks."""
import os
import subprocess
from typing import Dict, List, Optional, Tuple

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def normalize(data: Optional[bytes]) -> Optional[str]:
    if data is None:
        return None
    return data.decode("utf-8", errors="replace").replace("\r\n", "\n")


def norm_rel(path: str) -> str:
    return path.replace("\\", "/")


def git(args: List[str], data: Optional[bytes] = None) -> bytes:
    res = subprocess.run(["git"] + args, cwd=REPO_ROOT, input=data, capture_output=True)
    if res.returncode != 0:
        raise RuntimeError("git %s 失败: %s" % (" ".join(args), res.stderr.decode("utf-8", "replace").strip()))
    return res.stdout


def git_batch_read(specs: List[str]) -> Dict[str, Optional[bytes]]:
    """一个 git cat-file --batch 进程读多个对象（如 ':path'、'HEAD:path'）。"""
    result: Dict[str, Optional[bytes]] = {}
    if not specs:
        return result
    out = git(["cat-file", "--batch"], ("\n".join(specs) + "\n").encode("utf-8"))
    pos = 0
    for spec in specs:
        nl = out.index(b"\n", pos)
        header = out[pos:nl].decode("utf-8", "replace")
        pos = nl + 1
        if header.endswith(" missing") or header.endswith(" ambiguous"):
            result[spec] = None
            continue
        size = int(header.split(" ")[2])
        result[spec] = out[pos:pos + size]
        pos += size + 1
    return result


def staged_entries() -> List[Tuple[str, str, Optional[str]]]:
    """(状态, 路径, 重命名前路径)；删除项不返回。"""
    raw = git(["diff", "--cached", "--name-status", "-z", "-M"]).decode("utf-8", "replace")
    fields = raw.split("\0")
    entries: List[Tuple[str, str, Optional[str]]] = []
    i = 0
    while i < len(fields) and fields[i]:
        status = fields[i]
        if status[0] in "RC":
            entries.append((status[0], norm_rel(fields[i + 2]), norm_rel(fields[i + 1])))
            i += 3
        else:
            if status[0] != "D":
                entries.append((status[0], norm_rel(fields[i + 1]), None))
            i += 2
    return entries
