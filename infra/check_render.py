#!/usr/bin/env python3
"""Checks infra/main.tf for what `terraform validate` cannot see (docs/specs/f14-html-to-pdf.md AC-1878).

The renderer runs strangers' scripts, so two things must stay true of the Terraform however it is edited:

1. The renderer's account (`google_service_account.render_runtime`) is a `member` of no binding: it has
   no role on the project, a bucket, a database, a queue, a service or another account.
2. Neither the renderer nor the worker service has VPC access: there is no private network behind them.

It reads the text; it needs no Terraform, no provider and no credentials. Usage: check_render.py [main.tf]
"""

import re
import sys
from pathlib import Path


def blocks(text: str) -> list[tuple[str, str, str]]:
    """Every top-level `resource "type" "name" { ... }` as (type, name, body)."""
    found = []
    for start in re.finditer(r'^resource\s+"([^"]+)"\s+"([^"]+)"\s*\{', text, re.MULTILINE):
        depth, at = 1, start.end()
        while depth and at < len(text):
            depth += {"{": 1, "}": -1}.get(text[at], 0)
            at += 1
        found.append((start[1], start[2], text[start.end() : at - 1]))
    return found


def problems(text: str) -> list[str]:
    # Comments can say anything; only the configuration counts.
    text = re.sub(r"(?m)^\s*(#|//).*$", "", text)
    found = []
    resources = blocks(text)
    names = {(kind, name) for kind, name, _ in resources}
    for needed in (("google_service_account", "render_runtime"), ("google_cloud_run_v2_service", "render"), ("google_cloud_run_v2_service", "worker")):
        if needed not in names:
            found.append(f'{needed[0]}.{needed[1]} is missing')
    for kind, name, body in resources:
        where = f"{kind}.{name}"
        if "render_runtime" in body:
            # The only places the account may be named: its own service (which runs as it) and who may act as it.
            runs_as = kind == "google_cloud_run_v2_service" and name == "render"
            acted_as = kind == "google_service_account_iam_member" and re.search(r"service_account_id\s*=\s*google_service_account\.render_runtime", body)
            in_member = re.search(r"\bmembers?\s*=[^\n]*render_runtime", body)
            if in_member or not (runs_as or acted_as):
                found.append(f"{where} names the renderer's account: it must have no role and be in no binding")
        if kind == "google_cloud_run_v2_service" and name in ("render", "worker") and re.search(r"\bvpc_access\b|\bnetwork_interfaces\b", body):
            found.append(f"{where} has VPC access: it must have none")
        if kind == "google_cloud_run_v2_service" and name == "render":
            for setting, value in (("max_instance_request_concurrency", "1"), ("min_instance_count", "0")):
                if not re.search(rf"\b{setting}\s*=\s*{value}\b", body):
                    found.append(f"{where}: {setting} must be {value}")
            for env_name in re.findall(r'env\s*\{\s*name\s*=\s*"([^"]+)"', body):
                if env_name != "APP_ENV":
                    found.append(f"{where} sets {env_name}: its environment is APP_ENV and nothing else")
            if re.search(r'member\s*=\s*"allUsers"', body):
                found.append(f"{where} is public")
        if kind == "google_cloud_run_v2_service_iam_member" and re.search(r"google_cloud_run_v2_service\.render\b", body) and re.search(r"allUsers|allAuthenticatedUsers", body):
            found.append(f"{where} opens the renderer to everyone")
    return found


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("main.tf")
    wrong = problems(path.read_text(encoding="utf-8"))
    for line in wrong:
        print(f"check_render: {line}", file=sys.stderr)
    if wrong:
        sys.exit(1)
    print("check_render: the renderer's account is in no binding and neither service has VPC access")
