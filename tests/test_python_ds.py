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
    def test_visible_middle_mutation_without_full_buffer_copy(self):
        import tracer
        arr = _MockNdArray([[0.0] * 64 for _ in range(64)])
        arr.nbytes = 1000000
        copies = []
        arr.tobytes = lambda: copies.append(True) or bytes(65536)
        pool = tracer._PyValuePool(set(), set(), set(), tracer._Budget(64))
        first = pool.serialize(arr)
        self.assertEqual(first, pool.serialize(arr))
        arr._data[32][32] = 7.0
        second = pool.serialize(arr)
        self.assertNotEqual(first, second)
        self.assertEqual(pool.pool[second]["values"][32 * 64 + 32], 7.0)
        self.assertFalse(copies)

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

    def test_serialize_dispatch_and_3d_slices(self):
        import sys
        sys.path.insert(0, "src/engines/python")
        import tracer

        # Verifica que _PyValuePool.serialize() realmente despacha ndarray y DataFrame
        budget = tracer._Budget(64)
        pool = tracer._PyValuePool(set(), set(), set(), budget)
        arr2d = _MockNdArray([[1.0, 3.0], [5.0, 7.0]])
        vid_arr = pool.serialize(arr2d, "mat")
        node_arr = pool.pool[vid_arr]
        self.assertEqual(node_arr["kind"], "ndarray")
        self.assertAlmostEqual(node_arr["mean"], 4.0)
        self.assertAlmostEqual(node_arr["sum"], 16.0)
        self.assertIsNotNone(node_arr["std"])

        df = _MockDataFrame(["x", "y"], [[1, 10], [2, None]], ["int64", "float64"], index=[("A", 0), ("B", 1)])
        vid_df = pool.serialize(df, "df")
        node_df = pool.pool[vid_df]
        self.assertEqual(node_df["kind"], "dataframe")
        self.assertEqual(node_df["indexLabels"], ["A / 0", "B / 1"])
        self.assertEqual(node_df["colStats"][1]["nullCount"], 1)

        # Tensor 3D con múltiples cortes
        class _MockNd3(_MockNdArray):
            def __init__(self, data):
                self._data = data
                self.dtype = "int64"
                self.shape = (len(data), len(data[0]), len(data[0][0]))
                self.nbytes = 32
            def __getitem__(self, key):
                return _MockNdArray(self._data[key], self.dtype)

        t3 = _MockNd3([[[1, 2], [3, 4]], [[5, 6], [7, 8]]])
        _, node3 = tracer._serialize_ndarray_node(t3)
        self.assertEqual(node3["ndim"], 3)
        self.assertEqual(len(node3["slices"]), 2)
        self.assertEqual(node3["sliceLabels"], ["[0, :, :]", "[1, :, :]"])
        self.assertEqual(node3["slices"][1], [5, 6, 7, 8])
        json.dumps(node3, allow_nan=False)
