import re
from pathlib import Path


def _task_block(taskfile: str, task_name: str) -> str:
    match = re.search(rf"^  {re.escape(task_name)}:\n(?P<body>(?:    .*(?:\n|$))*)", taskfile, re.MULTILINE)
    assert match is not None, f"task {task_name} not found"
    return match.group(0)


def test_deploy_task_exports_remote_deploy_variables_to_script_environment():
    taskfile = Path("Taskfile.yml").read_text(encoding="utf-8")

    deploy_block = _task_block(taskfile, "deploy")

    assert "env:" in deploy_block
    expected_defaults = {
        "HOST": "n100",
        "PORT": "22",
        "USER": "w1ndys",
        "DIR": "/opt/easy-qfnu-xspj",
        "IMAGE_NAME": "easy-qfnu-xspj:latest",
    }
    for variable, default in expected_defaults.items():
        assert f"{variable}:" in deploy_block
        assert f"{{{{.{variable} | default \"{default}\"}}}}" in deploy_block
