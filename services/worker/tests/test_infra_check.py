"""infra/check_render.py: the text check that the renderer's account is in no binding (AC-1878).

It is run on the real infra/main.tf by CI's infra job; here it is shown to see each way of slipping the account
into a binding, by changing a copy of that file in memory. Nothing is applied and nothing leaves the machine.
"""

import importlib.util
from pathlib import Path

import pytest

INFRA = Path(__file__).resolve().parents[3] / "infra"
_spec = importlib.util.spec_from_file_location("check_render", INFRA / "check_render.py")
check_render = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_render)

MAIN = (INFRA / "main.tf").read_text(encoding="utf-8")

BINDING = """
resource "google_storage_bucket_iam_member" "sneaked" {
  bucket = "jobs"
  role   = "roles/storage.objectAdmin"
  member = %s
}
"""


def test_the_real_file_passes() -> None:
    assert check_render.problems(MAIN) == []


@pytest.mark.parametrize(
    "member",
    [
        '"serviceAccount:${google_service_account.render_runtime["staging"].email}"',
        '"serviceAccount:render-runtime-staging@my-project.iam.gserviceaccount.com"',
        '"serviceAccount:render-runtime-${each.key}@${var.project_id}.iam.gserviceaccount.com"',
    ],
    ids=["by-its-terraform-name", "by-its-email-written-out", "by-its-email-put-together"],
)
def test_a_binding_that_names_the_account_is_seen_however_it_is_named(member: str) -> None:
    wrong = check_render.problems(MAIN + BINDING % member)
    assert wrong == ["google_storage_bucket_iam_member.sneaked names the renderer's account: it must have no role and be in no binding"]


@pytest.mark.parametrize(
    "alias",
    [
        'locals {\n  renderer = "serviceAccount:${google_service_account.render_runtime["staging"].email}"\n}\n',
        'locals {\n  renderer = "serviceAccount:render-runtime-staging@my-project.iam.gserviceaccount.com"\n}\n',
        'data "google_service_account" "renderer" {\n  account_id = "render-runtime-staging"\n}\n',
    ],
    ids=["a-local-of-its-name", "a-local-of-its-email", "a-data-source"],
)
def test_a_second_name_for_the_account_is_refused_because_a_binding_through_it_could_not_be_seen(alias: str) -> None:
    through = MAIN + alias + BINDING % "local.renderer"
    wrong = check_render.problems(through)
    assert len(wrong) == 1 and "named outside a resource" in wrong[0]
    assert check_render.problems(MAIN + BINDING % "local.renderer") == []  # the control: the binding alone says nothing


def test_a_comment_may_say_its_name() -> None:
    assert check_render.problems(MAIN + "\n# render-runtime-staging has no role; see render_runtime above\n") == []
