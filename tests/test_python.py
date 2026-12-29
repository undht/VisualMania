import json
import unittest
from trace_bridge import _visualmania_run_trace


def run(code, steps=5000, memory=64):
    return json.loads(_visualmania_run_trace(code, "", steps, "[]", memory))


class TraceTests(unittest.TestCase):
    def test_interactive_stdin_wait_and_eof(self):
        code = 'name = input("Name: ")\nprint(name)'
        waiting = json.loads(
            _visualmania_run_trace(code, "", 5000, "[]", 64, True, False)
        )
        self.assertEqual(waiting["status"], "waiting_for_input")
        self.assertEqual(waiting["stdinRequest"]["targetName"], "stdin")
        self.assertEqual(waiting["fullStdout"], "Name: ")

        resumed = json.loads(
            _visualmania_run_trace(code, "Ada\n", 5000, "[]", 64, True, False)
        )
        self.assertEqual(resumed["status"], "ok")
        self.assertEqual(resumed["fullStdout"], "Name: Ada\n")

        eof = json.loads(
            _visualmania_run_trace("print(input())", "", 5000, "[]", 64, True, True)
        )
        self.assertEqual(eof["status"], "runtime_error")
        self.assertEqual(eof["runtimeError"]["signal"], "EOFError")

    def test_limits(self):
        t = run("while True:\n    pass", 3)
        self.assertEqual(t["status"], "step_limit_exceeded")
        self.assertEqual(len(t["steps"]), 3)
        t = run("x=1\nprint('a'*600000)", memory=1)
        self.assertEqual(t["status"], "memory_limit_exceeded")
        self.assertTrue(t["metadata"]["truncated"])

    def test_large_live_list(self):
        t = run("a=[0]*300000\nprint(len(a))", memory=1)
        self.assertEqual(t["status"], "memory_limit_exceeded")

    def test_unicode(self):
        t = run('print("😀XYZ",end="")')
        self.assertEqual(t["steps"][-1]["io"]["stdoutLen"], 5)

    def test_large_integer(self):
        t = run("x=9007199254740993\nprint(x)")
        self.assertTrue(any(v.get("value") == "9007199254740993" for v in t["valuePool"]))

    def test_deleted(self):
        t = run("x=123\ndel x\ny=4\nprint(y)")
        self.assertTrue(any("x" in s["diff"].get("removedGlobals", []) for s in t["steps"]))

    def test_list_preview(self):
        t = run("a=list(range(128))\na.append(128)\nprint(len(a))")
        self.assertTrue(any(v.get("originalLength") == 129 for v in t["valuePool"]))

    def test_sandbox_blocks_dangerous_imports_and_builtins(self):
        for snippet in ("import js", "import os", "open('x')", "eval('1+1')"):
            t = run(snippet)
            self.assertEqual(t["status"], "runtime_error", snippet)

    def test_safe_sys_and_system_exit(self):
        t = run("import sys\nsys.setrecursionlimit(1500)\nprint(1)\nsys.exit(0)\nprint(2)")
        self.assertEqual(t["status"], "ok")
        self.assertEqual(t["fullStdout"], "1\n")
        t_err = run("import sys\nsys.exit(2)")
        self.assertEqual(t_err["status"], "runtime_error")
        t_trace = run("import sys\nsys.settrace(None)")
        self.assertEqual(t_trace["status"], "runtime_error")

    def test_throwing_repr_does_not_break_tracing(self):
        t = run("class Bad:\n    def __repr__(self):\n        raise RuntimeError('boom')\nb = Bad()\nprint('ok')")
        self.assertEqual(t["status"], "ok")
        self.assertEqual(t["fullStdout"], "ok\n")

    def test_string_grid_detection(self):
        t = run('tablero = ["TFTT", "TTTT", "TEET"]\nwords = ["cat", "car", "dog"]\ns = [list("TFTT"), list("TTTT")]\ngrid = [[1, 2], [3, 4]]')
        self.assertEqual(t["status"], "ok")
        by_var = {v["primaryVars"][0]: v["type"] for v in t["detectedViews"]}
        self.assertEqual(by_var.get("tablero"), "grid_maze")
        self.assertEqual(by_var.get("s"), "grid_maze")
        self.assertEqual(by_var.get("words"), "array_pointers")
        self.assertEqual(by_var.get("grid"), "dp_table")
