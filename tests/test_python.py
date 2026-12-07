import json
import unittest
from trace_bridge import _visualmania_run_trace


def run(code, steps=5000, memory=64):
    return json.loads(_visualmania_run_trace(code, "", steps, "[]", memory))


class TraceTests(unittest.TestCase):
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
