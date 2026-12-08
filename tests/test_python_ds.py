import json
import math
import unittest
from trace_bridge import _visualmania_run_trace


def run_trace(code, steps=5000, memory=64):
    raw = _visualmania_run_trace(code, "", steps, "[]", memory)
    # Must be strict valid JSON (no NaN / Infinity tokens)
    return json.loads(raw)


class _MockNdArray:
    __module__ = "numpy"

    def __init__(self, data, dtype="float64"):
        self._data = data
        self.dtype = dtype
        if isinstance(data, list) and data and isinstance(data[0], list):
            self.shape = (len(data), len(data[0]))
        elif isinstance(data, list):
            self.shape = (len(data),)
        else:
            self.shape = ()
        self.nbytes = 16

    def __getitem__(self, key):
        if isinstance(key, tuple):
            r_sl, c_sl = key
            return _MockNdArray([row[c_sl] for row in self._data[r_sl]], self.dtype)
        return _MockNdArray(self._data[key], self.dtype)

    def tolist(self):
        return self._data

    def tobytes(self):
        return repr(self._data).encode("utf-8")


_MockNdArray.__name__ = "ndarray"


class _MockIndex:
    def __init__(self, items):
        self._items = items

    def tolist(self):
        return list(self._items)


class _MockIloc:
    def __init__(self, df):
        self._df = df

    def __getitem__(self, key):
        if isinstance(key, tuple):
            r_sl, c_sl = key
            rows = self._df._rows[r_sl]
            if isinstance(r_sl, int):
                return _MockIndex(rows[c_sl])
            cols = self._df._cols[c_sl]
            dtypes = self._df._dtypes[c_sl]
            idx = self._df._index[r_sl]
            return _MockDataFrame(cols, [r[c_sl] for r in rows], dtypes, idx)
        return self._df


class _MockDataFrame:
    __module__ = "pandas.core.frame"

    def __init__(self, cols, rows, dtypes=None, index=None):
        self._cols = list(cols)
        self._rows = [list(r) for r in rows]
        self._dtypes = list(dtypes) if dtypes else ["object"] * len(cols)
        self._index = list(index) if index else list(range(len(rows)))
        self.shape = (len(self._rows), len(self._cols))
        self.columns = _MockIndex(self._cols)
        self.dtypes = _MockIndex(self._dtypes)
        self.index = _MockIndex(self._index)
        self.iloc = _MockIloc(self)

    def itertuples(self, index=False, name=None):
        return [tuple(r) for r in self._rows]


_MockDataFrame.__name__ = "DataFrame"


class DataScienceTracerTests(unittest.TestCase):
    def test_strict_json_no_nan_or_inf_and_bounded_snapshots(self):
        import sys
        sys.path.insert(0, "src/engines/python")
        import tracer

        # Test ndarray with NaN, Inf, -Inf, and >64 columns truncation
        arr = _MockNdArray([[1.0, float("nan"), float("inf"), float("-inf")] + [2.0] * 70])
        key1, node1 = tracer._serialize_ndarray_node(arr)
        self.assertEqual(node1["kind"], "ndarray")
        self.assertEqual(node1["sampleCols"], 64)
        self.assertTrue(node1["truncated"])
        self.assertEqual(node1["nanCount"], 1)
        self.assertIn("Inf", node1["values"])
        self.assertIn("-Inf", node1["values"])
        json.dumps(node1, allow_nan=False)

        # Identical ndarray produces identical intern key (zero-copy vid reuse)
        key2, _ = tracer._serialize_ndarray_node(arr)
        self.assertEqual(key1, key2)

        # Test DataFrame >200 rows truncates to 50 rows cleanly and serializes without NaN
        big_rows = [[i, float("nan") if i % 2 == 0 else float(i) * 1.5] for i in range(220)]
        df = _MockDataFrame(["id", "score"], big_rows, ["int64", "float64"])
        df_key1, df_node = tracer._serialize_dataframe_node(df, is_series=False)
        self.assertEqual(df_node["kind"], "dataframe")
        self.assertEqual(df_node["totalRows"], 220)
        self.assertEqual(len(df_node["rows"]), 50)
        self.assertTrue(df_node["truncatedRows"])
        self.assertEqual(df_node["nullCount"], 25)
        json.dumps(df_node, allow_nan=False)

        df_key2, _ = tracer._serialize_dataframe_node(df, is_series=False)
        self.assertEqual(df_key1, df_key2)

    def test_real_numpy_and_pandas_if_installed(self):
        try:
            import numpy as np  # noqa: F401
            import pandas as pd  # noqa: F401
        except ImportError:
            return
        code = """
import numpy as np
import pandas as pd
arr = np.array([[1.0, np.nan], [np.inf, -np.inf]])
df = pd.DataFrame({"a": list(range(220)), "b": [np.nan if i == 0 else float(i) for i in range(220)]})
x = 1
x = 2
"""
        t = run_trace(code)
        self.assertEqual(t["status"], "ok")
        kinds = {v["kind"] for v in t["valuePool"]}
        self.assertIn("ndarray", kinds)
        self.assertIn("dataframe", kinds)
        df_nodes = [v for v in t["valuePool"] if v["kind"] == "dataframe"]
        self.assertEqual(len(df_nodes), 1, "Unmodified DataFrame should reuse vid across steps")
        self.assertEqual(len(df_nodes[0]["rows"]), 50)
        self.assertEqual(df_nodes[0]["totalRows"], 220)

    def test_sandbox_keeps_dangerous_modules_blocked(self):
        for snippet in ("import os", "import js", "open('/etc/passwd')", "import subprocess"):
            t = run_trace(snippet)
            self.assertEqual(t["status"], "runtime_error", snippet)
