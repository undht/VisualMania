"""VisualMania Python trace engine. Loaded as text by Vite."""
import ast
import builtins
import collections
import heapq
import io
import itertools
import json
import sys
import time
import traceback
import math
import hashlib
import re

KEYFRAME_INTERVAL = 32
MAX_CONTAINER_ITEMS = 128
MAX_DEPTH = 4
MAX_RECURSION_LIMIT = 2000

_ALLOWED_MODULES = frozenset({
    "abc", "array", "base64", "bisect", "calendar", "cmath", "collections",
    "copy", "dataclasses", "datetime", "decimal", "difflib", "enum",
    "fractions", "functools", "graphlib", "hashlib", "heapq", "itertools",
    "json", "math", "numbers", "operator", "pprint", "queue", "random", "re",
    "statistics", "string", "struct", "textwrap", "time", "types", "typing",
    "unicodedata", "weakref", "zlib",
    "numpy", "pandas", "dateutil", "python_dateutil", "pytz", "six", "warnings", "csv",
})

_BLOCKED_BUILTINS = frozenset({
    "open", "compile", "eval", "exec", "breakpoint", "__loader__", "__spec__",
})


class _StepLimitExceeded(BaseException):
    pass


class _MemoryLimit(BaseException):
    pass


class _StdinWait(BaseException):
    def __init__(self, line):
        super().__init__("VisualMania stdin wait")
        self.line = line


def _utf16(text):
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def _estimate_bytes(value, depth=0):
    if depth > 6 or value is None or isinstance(value, bool):
        return 8
    if isinstance(value, int):
        return 12
    if isinstance(value, float):
        return 16
    if isinstance(value, str):
        return 24 + 2 * len(value)
    if isinstance(value, (list, tuple)):
        total = 32
        for item in value:
            total += _estimate_bytes(item, depth + 1)
        return total
    if isinstance(value, dict):
        total = 48
        for k, v in value.items():
            total += 24 + 2 * len(str(k)) + _estimate_bytes(v, depth + 1)
        return total
    return 32


class _Budget:
    def __init__(self, mib):
        self.remaining = mib * 1048576

    def charge(self, size):
        self.remaining -= size
        if self.remaining < 0:
            raise _MemoryLimit()

    def observe(self, value):
        # Check individual visible containers without charging them again on every step.
        if isinstance(value, (list, tuple, dict, set, frozenset, bytes, bytearray, str, collections.deque)):
            if sys.getsizeof(value, 0) > self.remaining:
                raise _MemoryLimit()
        elif _is_numpy_ndarray(value):
            if int(getattr(value, "nbytes", 0)) > self.remaining:
                raise _MemoryLimit()

    def record(self, value):
        self.charge(64 + _estimate_bytes(value))


class _SafeSys:
    def __init__(self, stdin_obj, stdout_obj):
        self.stdin = stdin_obj
        self.stdout = stdout_obj
        self.stderr = stdout_obj
        self.maxsize = sys.maxsize
        self.version_info = sys.version_info

    def getrecursionlimit(self):
        return sys.getrecursionlimit()

    def setrecursionlimit(self, limit):
        n = int(limit)
        if n < 64:
            raise ValueError("recursion limit too low")
        sys.setrecursionlimit(min(n, MAX_RECURSION_LIMIT))

    def exit(self, code=0):
        raise SystemExit(code)


class _SafeIo:
    StringIO = io.StringIO
    BytesIO = io.BytesIO


def _build_safe_builtins(tracking_in, tracking_out):
    safe_sys = _SafeSys(tracking_in, tracking_out)
    safe_io = _SafeIo()
    orig_import = builtins.__import__

    def guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
        if level != 0:
            raise ImportError("Relative imports are not allowed in VisualMania sandbox")
        top = name.split(".", 1)[0]
        if top == "sys":
            return safe_sys
        if top == "io":
            return safe_io
        if top not in _ALLOWED_MODULES:
            raise ImportError(f"Module '{name}' is blocked in VisualMania sandbox")
        return orig_import(name, globals, locals, fromlist, level)

    safe_dict = {
        k: v for k, v in vars(builtins).items() if k not in _BLOCKED_BUILTINS
    }
    safe_dict["__import__"] = guarded_import
    safe_dict["exit"] = safe_sys.exit
    safe_dict["quit"] = safe_sys.exit
    return safe_dict



class _TrackingStdin:
    def __init__(self, text: str, interactive: bool = False, eof_closed: bool = False):
        self._buf = io.StringIO(text)
        self.consumed = 0
        self.interactive = interactive and not eof_closed
        self.current_line = 1

    def read(self, size=-1):
        if self.interactive:
            pos = self._buf.tell()
            self._buf.seek(0, io.SEEK_END)
            end = self._buf.tell()
            self._buf.seek(pos)
            if pos >= end:
                raise _StdinWait(self.current_line)
        out = self._buf.read(size)
        self.consumed += _utf16(out)
        return out

    def readline(self, size=-1):
        pos = self._buf.tell()
        if self.interactive:
            self._buf.seek(0, io.SEEK_END)
            end = self._buf.tell()
            self._buf.seek(pos)
            if pos >= end:
                raise _StdinWait(self.current_line)
            remaining = self._buf.read()
            self._buf.seek(pos)
            if "\n" not in remaining:
                raise _StdinWait(self.current_line)
        out = self._buf.readline(size)
        self.consumed += _utf16(out)
        return out

    def readlines(self, hint=-1):
        out = self._buf.readlines(hint)
        self.consumed += sum(map(_utf16, out))
        return out

    def __iter__(self):
        return self

    def __next__(self):
        line = self.readline()
        if line == "":
            raise StopIteration
        return line

    def isatty(self):
        return False

    def append_text(self, s: str):
        pos = self._buf.tell()
        self._buf.seek(0, io.SEEK_END)
        self._buf.write(s)
        self._buf.seek(pos)


class _TrackingStdout:
    def __init__(self, budget):
        self.budget = budget
        self.units = 0
        self._chunks = []
        self._full = ""
        self.unflushed = False

    def write(self, s):
        text = str(s)
        units = _utf16(text)
        self.budget.charge(2 * units)
        self.units += units
        if text:
            self.unflushed = True
        self._chunks.append(text)
        self._full += text
        return len(text)

    def flush(self):
        self.unflushed = False

    def pop_delta(self):
        if not self._chunks:
            return ""
        delta = "".join(self._chunks)
        self._chunks.clear()
        return delta

    @property
    def full(self):
        return self._full



MAX_DF_ROWS = 50
MAX_DF_COLS = 16
MAX_NDARRAY_DIM = 64
MAX_NDARRAY_CELLS = 4096
MAX_NDARRAY_SLICES = 8


def _is_numpy_ndarray(val):
    t = type(val)
    return t.__name__ == "ndarray" and (t.__module__ == "numpy" or t.__module__.startswith("numpy."))


def _is_numpy_scalar(val):
    t = type(val)
    tmod = getattr(t, "__module__", "")
    return (tmod == "numpy" or tmod.startswith("numpy.")) and hasattr(val, "item") and not _is_numpy_ndarray(val)


def _is_pandas_df(val):
    t = type(val)
    return t.__name__ == "DataFrame" and t.__module__.startswith("pandas")


def _is_pandas_series(val):
    t = type(val)
    return t.__name__ == "Series" and t.__module__.startswith("pandas")


def _format_index_label(idx):
    if isinstance(idx, tuple):
        return " / ".join(str(p) for p in idx)[:32]
    return str(idx)[:32]


def _extract_index_name(index_obj):
    names = getattr(index_obj, "names", None)
    if names:
        clean = [str(n) for n in names if n is not None]
        if clean:
            return " / ".join(clean)[:32]
    name = getattr(index_obj, "name", None)
    return str(name)[:32] if name is not None else ""


def _sanitize_ds_scalar(val):
    if val is None:
        return None
    t = type(val)
    tmod = getattr(t, "__module__", "")
    tname = t.__name__
    if tmod.startswith("pandas") and tname in ("NAType", "NaTType"):
        return None
    if tmod.startswith("numpy") and hasattr(val, "item") and not _is_numpy_ndarray(val):
        try:
            val = val.item()
        except Exception:
            return str(val)
    if isinstance(val, bool):
        return val
    if isinstance(val, int):
        return str(val) if abs(val) > 9007199254740991 else val
    if isinstance(val, float):
        if math.isnan(val):
            return None
        if math.isinf(val):
            return "Inf" if val > 0 else "-Inf"
        return val
    if isinstance(val, str):
        return val[:120]
    if hasattr(val, "isoformat"):
        try:
            return str(val.isoformat())
        except Exception:
            pass
    try:
        if val != val:
            return None
    except Exception:
        pass
    return str(val)[:120]


def _flatten_2d_sample(view, max_rows, max_cols):
    vshape = [int(d) for d in getattr(view, "shape", ())]
    if len(vshape) == 0:
        return 1, 1, [_sanitize_ds_scalar(view.item() if hasattr(view, "item") else view)], False
    if len(vshape) == 1:
        cols = min(vshape[0], max_cols)
        sub = view[:cols]
        return 1, cols, [_sanitize_ds_scalar(x) for x in sub.tolist()], vshape[0] > max_cols
    rows = min(vshape[0], max_rows)
    cols = min(vshape[1], max_cols)
    trunc = vshape[0] > max_rows or vshape[1] > max_cols
    if rows * cols > MAX_NDARRAY_CELLS:
        rows = max(1, MAX_NDARRAY_CELLS // max(1, cols))
        trunc = True
    sub = view[:rows, :cols]
    return rows, cols, [_sanitize_ds_scalar(x) for row in sub.tolist() for x in row], trunc


def _serialize_ndarray_node(val):
    shape = [int(d) for d in getattr(val, "shape", ())]
    dtype_str = str(getattr(val, "dtype", "object"))
    ndim = len(shape)
    total_size = 1
    for d in shape:
        total_size *= d
    if ndim == 0:
        total_size = 1

    slices_data = None
    slice_labels = None
    truncated = False

    if ndim >= 3:
        # Reduce >3D down to 3D by indexing leading axes at 0, then sample up to MAX_NDARRAY_SLICES along axis 0
        prefix = []
        view3 = val
        while len(getattr(view3, "shape", ())) > 3:
            if view3.shape[0] == 0:
                break
            prefix.append("0")
            view3 = view3[0]
        v3shape = [int(d) for d in getattr(view3, "shape", ())]
        if len(v3shape) == 3 and v3shape[0] > 0:
            depth = min(v3shape[0], MAX_NDARRAY_SLICES)
            per_slice_max_rows = max(1, min(MAX_NDARRAY_DIM, MAX_NDARRAY_CELLS // max(1, depth * min(max(1, v3shape[2]), MAX_NDARRAY_DIM))))
            slices_data = []
            slice_labels = []
            sample_rows, sample_cols = 0, 0
            truncated = ndim > 3 or v3shape[0] > MAX_NDARRAY_SLICES
            for s_idx in range(depth):
                r_cnt, c_cnt, vals_s, tr_s = _flatten_2d_sample(view3[s_idx], per_slice_max_rows, MAX_NDARRAY_DIM)
                if s_idx == 0:
                    sample_rows, sample_cols = r_cnt, c_cnt
                slices_data.append(vals_s)
                lbl_parts = prefix + [str(s_idx), ":", ":"]
                slice_labels.append("[" + ", ".join(lbl_parts) + "]")
                if tr_s:
                    truncated = True
            raw_vals = slices_data[0]
        else:
            sample_rows, sample_cols, raw_vals, truncated = 0, 0, [], True
    else:
        sample_rows, sample_cols, raw_vals, truncated = _flatten_2d_sample(val, MAX_NDARRAY_DIM, MAX_NDARRAY_DIM)

    # Fingerprint exactly the bounded display state. Sampling the ends of the
    # full buffer misses visible edits and tobytes() copies the entire tensor.
    encoded = json.dumps(slices_data or raw_vals, allow_nan=False, separators=(",", ":")).encode()
    digest = hashlib.blake2b(encoded, digest_size=16).digest()

    finite_nums = []
    nan_count = 0
    inf_count = 0
    true_count = 0
    is_bool_arr = dtype_str == "bool"
    sample_pool = [v for sl in slices_data for v in sl] if slices_data else raw_vals
    for item in sample_pool:
        if item is None:
            nan_count += 1
        elif item in ("Inf", "-Inf"):
            inf_count += 1
        elif isinstance(item, bool):
            is_bool_arr = True
            if item:
                true_count += 1
        elif isinstance(item, (int, float)):
            finite_nums.append(float(item))

    min_v = min(finite_nums) if finite_nums else None
    max_v = max(finite_nums) if finite_nums else None
    sum_v = sum(finite_nums) if finite_nums else None
    mean_v = (sum_v / len(finite_nums)) if finite_nums else None
    if finite_nums:
        var_v = sum((x - mean_v) ** 2 for x in finite_nums) / len(finite_nums)
        std_v = math.sqrt(var_v)
    else:
        std_v = None

    key = ("ndarray", tuple(shape), dtype_str, digest)
    node = {
        "kind": "ndarray",
        "typeName": "ndarray",
        "dtype": dtype_str,
        "shape": shape,
        "ndim": ndim,
        "size": total_size,
        "sampleRows": sample_rows,
        "sampleCols": sample_cols,
        "values": raw_vals,
        "min": min_v,
        "max": max_v,
        "mean": mean_v,
        "std": std_v,
        "sum": sum_v,
        "nanCount": nan_count,
        "infCount": inf_count,
        "truncated": truncated,
    }
    if is_bool_arr:
        node["trueCount"] = true_count
    if slices_data is not None:
        node["slices"] = slices_data
        node["sliceLabels"] = slice_labels
    return key, node


def _compute_col_stats(rows, col_idx):
    nulls = 0
    uniq = set()
    nums = []
    for r in rows:
        cell = r[col_idx] if col_idx < len(r) else None
        if cell is None:
            nulls += 1
        else:
            if len(uniq) < 256:
                uniq.add(cell)
            if isinstance(cell, (int, float)) and not isinstance(cell, bool):
                nums.append(float(cell))
    stat = {
        "nullCount": nulls,
        "uniqueCount": len(uniq),
    }
    if nums:
        mean_v = sum(nums) / len(nums)
        var_v = sum((x - mean_v) ** 2 for x in nums) / len(nums)
        stat["min"] = min(nums)
        stat["max"] = max(nums)
        stat["mean"] = mean_v
        stat["std"] = math.sqrt(var_v)
    return stat


def _serialize_dataframe_node(val, is_series=False):
    if is_series:
        total_rows = int(len(val))
        total_cols = 1
        truncated_rows = total_rows > 64
        truncated_cols = False
        sub = val.iloc[:64]
        col_name = str(val.name) if getattr(val, "name", None) is not None else "value"
        columns = [col_name]
        dtypes = [str(getattr(val, "dtype", "object"))]
        index_name = _extract_index_name(sub.index)
        index_labels = [_format_index_label(idx) for idx in sub.index.tolist()]
        raw_col = sub.tolist()
        rows = [[_sanitize_ds_scalar(x)] for x in raw_col]
        null_count = sum(1 for r in rows if r[0] is None)
        col_stats = [_compute_col_stats(rows, 0)]
        tail_sig = _sanitize_ds_scalar(val.iloc[-1]) if truncated_rows else None
        key = (
            "dataframe",
            "Series",
            total_rows,
            col_name,
            dtypes[0],
            index_name,
            tuple(index_labels),
            tuple(r[0] for r in rows),
            tail_sig,
        )
        node = {
            "kind": "dataframe",
            "typeName": "Series",
            "columns": columns,
            "dtypes": dtypes,
            "indexName": index_name,
            "indexLabels": index_labels,
            "rows": rows,
            "colStats": col_stats,
            "totalRows": total_rows,
            "totalCols": total_cols,
            "truncatedRows": truncated_rows,
            "truncatedCols": truncated_cols,
            "nullCount": null_count,
        }
        return key, node

    total_rows = int(val.shape[0])
    total_cols = int(val.shape[1])
    truncated_rows = total_rows > MAX_DF_ROWS
    truncated_cols = total_cols > MAX_DF_COLS
    sub = val.iloc[:MAX_DF_ROWS, :MAX_DF_COLS]
    columns = [
        (" / ".join(str(p) for p in c) if isinstance(c, tuple) else str(c))[:40]
        for c in sub.columns.tolist()
    ]
    dtypes = [str(dt) for dt in sub.dtypes.tolist()]
    index_name = _extract_index_name(sub.index)
    index_labels = [_format_index_label(idx) for idx in sub.index.tolist()]
    rows = []
    null_count = 0
    for raw_row in sub.itertuples(index=False, name=None):
        clean_row = []
        for cell in raw_row:
            sc = _sanitize_ds_scalar(cell)
            if sc is None:
                null_count += 1
            clean_row.append(sc)
        rows.append(clean_row)
    col_stats = [_compute_col_stats(rows, c_idx) for c_idx in range(len(columns))]
    tail_sig = None
    if truncated_rows and total_cols > 0:
        try:
            tail_sig = tuple(_sanitize_ds_scalar(x) for x in val.iloc[-1, : min(4, total_cols)].tolist())
        except Exception:
            tail_sig = None
    key = (
        "dataframe",
        "DataFrame",
        total_rows,
        total_cols,
        tuple(columns),
        tuple(dtypes),
        index_name,
        tuple(index_labels),
        tuple(tuple(r) for r in rows),
        tail_sig,
    )
    node = {
        "kind": "dataframe",
        "typeName": "DataFrame",
        "columns": columns,
        "dtypes": dtypes,
        "indexName": index_name,
        "indexLabels": index_labels,
        "rows": rows,
        "colStats": col_stats,
        "totalRows": total_rows,
        "totalCols": total_cols,
        "truncatedRows": truncated_rows,
        "truncatedCols": truncated_cols,
        "nullCount": null_count,
    }
    return key, node


def _infer_role(name: str) -> str:
    if name in ("i", "j", "k", "idx", "step"):
        return "loop_counter"
    if name in ("l", "r", "lo", "hi", "low", "high", "mid", "left", "right", "ptr"):
        return "pointer_index"
    if any(name.startswith(p) for p in ("sum", "ans", "best", "res", "total", "cnt", "count", "max", "min")):
        return "accumulator"
    if any(name.startswith(p) for p in ("ok", "flag", "found", "vis", "is_")):
        return "flag"
    return "general"


class _PyValuePool:
    def __init__(self, heapq_obj_ids, heapq_var_names, stack_var_names, budget):
        self.budget = budget
        self.pool = []
        self._intern = {}
        self._heapq_obj_ids = heapq_obj_ids
        self._heapq_var_names = heapq_var_names
        self._stack_var_names = stack_var_names

    def _intern_node(self, key, node):
        existing = self._intern.get(key)
        if existing is not None:
            return existing
        vid = len(self.pool)
        self.budget.record(node)
        self.pool.append(node)
        if len(self._intern) < 32768:
            self._intern[key] = vid
        return vid

    def alloc_primitive(self, value, type_name: str, role: str = "general") -> int:
        can_intern = (
            isinstance(value, (bool, int, float))
            or value is None
            or (isinstance(value, str) and len(value) <= 64)
        )
        if can_intern:
            key = ("primitive", type_name, role, type(value).__name__, value)
            return self._intern_node(
                key,
                {"kind": "primitive", "typeName": type_name, "value": value, "role": role},
            )
        vid = len(self.pool)
        self.budget.charge(128 + 2 * len(str(value)))
        self.pool.append({"kind": "primitive", "typeName": type_name, "value": value, "role": role})
        return vid

    def serialize(self, val, var_name: str = "", depth: int = 0, seen_ids=None) -> int:
        if seen_ids is None:
            seen_ids = set()

        self.budget.observe(val)
        role = _infer_role(var_name) if var_name else "general"

        if val is None:
            return self.alloc_primitive("None", "NoneType", role)
        if isinstance(val, bool):
            return self.alloc_primitive(val, "bool", role)
        if isinstance(val, int):
            return self.alloc_primitive(str(val) if abs(val) > 9007199254740991 else val, "int", role)
        if isinstance(val, float):
            if math.isnan(val):
                return self.alloc_primitive("nan", "float", role)
            if val == float("inf"):
                return self.alloc_primitive("inf", "float", role)
            if val == float("-inf"):
                return self.alloc_primitive("-inf", "float", role)
            return self.alloc_primitive(val, "float", role)
        if isinstance(val, str):
            return self.alloc_primitive(val, "str", role)
        if _is_numpy_ndarray(val):
            key, node = _serialize_ndarray_node(val)
            return self._intern_node(key, node)
        if _is_pandas_df(val):
            key, node = _serialize_dataframe_node(val, is_series=False)
            return self._intern_node(key, node)
        if _is_pandas_series(val):
            key, node = _serialize_dataframe_node(val, is_series=True)
            return self._intern_node(key, node)
        if _is_numpy_scalar(val):
            sc = _sanitize_ds_scalar(val)
            if sc is None:
                return self.alloc_primitive("nan", type(val).__name__, role)
            if isinstance(sc, bool):
                return self.alloc_primitive(sc, "bool", role)
            if isinstance(sc, int):
                return self.alloc_primitive(sc, "int", role)
            if isinstance(sc, float):
                return self.alloc_primitive(sc, "float", role)
            return self.alloc_primitive(str(sc), type(val).__name__, role)

        obj_id = id(val)
        if depth >= MAX_DEPTH or obj_id in seen_ids:
            return self.alloc_primitive(repr(val)[:48], type(val).__name__, role)

        next_seen = seen_ids | {obj_id}

        if isinstance(val, list):
            if obj_id in self._heapq_obj_ids or (depth == 0 and var_name in self._heapq_var_names):
                node_vids = tuple(
                    self.serialize(x, "", depth + 1, next_seen)
                    for x in val[:MAX_CONTAINER_ITEMS]
                )
                return self._intern_node(
                    ("stl_heap", "heapq", node_vids),
                    {
                        "kind": "stl_heap",
                        "container": "heapq",
                        "typeName": "heapq",
                        "isMinHeap": True,
                        "heapNodeVids": list(node_vids),
                    },
                )
            if depth == 0 and var_name in self._stack_var_names:
                elem_vids = tuple(
                    self.serialize(x, "", depth + 1, next_seen)
                    for x in val[:MAX_CONTAINER_ITEMS]
                )
                return self._intern_node(
                    ("stl_linear", "stack", elem_vids),
                    {
                        "kind": "stl_linear",
                        "container": "stack",
                        "typeName": "list (stack)",
                        "elementVids": list(elem_vids),
                    },
                )
            elem_vids = tuple(
                self.serialize(x, "", depth + 1, next_seen)
                for x in val[:MAX_CONTAINER_ITEMS]
            )
            is_2d = bool(val and isinstance(val[0], list))
            return self._intern_node(
                ("array", "list", is_2d, len(val), elem_vids),
                {
                    "kind": "array",
                    "typeName": "list",
                    "elementVids": list(elem_vids),
                    "originalLength": len(val),
                    "capacity": len(val),
                    "is2D": is_2d,
                },
            )

        if isinstance(val, collections.deque):
            elem_vids = tuple(
                self.serialize(x, "", depth + 1, next_seen)
                for x in itertools.islice(val, MAX_CONTAINER_ITEMS)
            )
            return self._intern_node(
                ("stl_linear", "deque", elem_vids),
                {
                    "kind": "stl_linear",
                    "container": "deque",
                    "typeName": "deque",
                    "elementVids": list(elem_vids),
                },
            )

        if isinstance(val, dict):
            entries = []
            entry_keys = []
            for idx, (k, v) in enumerate(val.items()):
                if idx >= MAX_CONTAINER_ITEMS:
                    break
                k_vid = self.serialize(k, "", depth + 1, next_seen)
                v_vid = self.serialize(v, "", depth + 1, next_seen)
                entries.append({"keyVid": k_vid, "valueVid": v_vid})
                entry_keys.append((k_vid, v_vid))
            tname = type(val).__name__
            return self._intern_node(
                ("stl_associative", "dict", tname, tuple(entry_keys)),
                {
                    "kind": "stl_associative",
                    "container": "dict",
                    "typeName": tname,
                    "entries": entries,
                },
            )

        if isinstance(val, (set, frozenset)):
            try:
                sorted_items = sorted(itertools.islice(val, MAX_CONTAINER_ITEMS), key=lambda x: (str(type(x)), repr(x)))
            except Exception:
                sorted_items = itertools.islice(val, MAX_CONTAINER_ITEMS)
            entries = []
            entry_keys = []
            for idx, item in enumerate(sorted_items):
                if idx >= MAX_CONTAINER_ITEMS:
                    break
                k_vid = self.serialize(item, "", depth + 1, next_seen)
                entries.append({"keyVid": k_vid})
                entry_keys.append(k_vid)
            tname = type(val).__name__
            return self._intern_node(
                ("stl_associative", "set", tname, tuple(entry_keys)),
                {
                    "kind": "stl_associative",
                    "container": "set",
                    "typeName": tname,
                    "entries": entries,
                },
            )

        if isinstance(val, tuple):
            if len(val) == 2:
                v0 = self.serialize(val[0], "", depth + 1, next_seen)
                v1 = self.serialize(val[1], "", depth + 1, next_seen)
                return self._intern_node(
                    ("pair", "tuple", v0, v1),
                    {"kind": "pair", "typeName": "tuple", "firstVid": v0, "secondVid": v1},
                )
            elem_vids = tuple(
                self.serialize(x, "", depth + 1, next_seen)
                for x in val[:MAX_CONTAINER_ITEMS]
            )
            return self._intern_node(
                ("array", "tuple", len(val), elem_vids),
                {
                    "kind": "array",
                    "typeName": "tuple",
                    "elementVids": list(elem_vids),
                    "capacity": len(val),
                    "originalLength": len(val),
                    "is2D": False,
                },
            )

        if hasattr(val, "__dict__"):
            fields = {}
            field_keys = []
            try:
                items = list(itertools.islice(vars(val).items(), MAX_CONTAINER_ITEMS))
            except Exception:
                items = []
            for k, v in items:
                if str(k).startswith("_") or callable(v):
                    continue
                f_vid = self.serialize(v, str(k), depth + 1, next_seen)
                fields[str(k)] = f_vid
                field_keys.append((str(k), f_vid))
            tname = type(val).__name__
            return self._intern_node(
                ("struct", tname, tuple(field_keys)),
                {"kind": "struct", "typeName": tname, "fields": fields},
            )

        try:
            rep = repr(val)[:48]
        except Exception:
            rep = f"<{type(val).__name__}>"
        return self.alloc_primitive(rep, type(val).__name__, role)

    def format_short(self, vid: int, depth: int = 0) -> str:
        if vid is None or vid < 0 or vid >= len(self.pool):
            return "None"
        node = self.pool[vid]
        kind = node["kind"]
        if kind == "primitive":
            v = node["value"]
            if node["typeName"] == "str":
                return f'"{v}"'
            if node["typeName"] == "bool":
                return "True" if v else "False"
            return str(v)
        if kind == "array":
            limit = 4 if depth > 0 else 5
            items = [self.format_short(i, depth + 1) for i in node["elementVids"][:limit]]
            suffix = ", …" if len(node["elementVids"]) > limit else ""
            return f"[{', '.join(items)}{suffix}]"
        if kind == "stl_linear":
            items = [self.format_short(i, depth + 1) for i in node["elementVids"][:5]]
            suffix = ", …" if len(node["elementVids"]) > 5 else ""
            return f"{node['container']}({len(node['elementVids'])}) [{', '.join(items)}{suffix}]"
        if kind == "stl_heap":
            top_s = self.format_short(node["heapNodeVids"][0], depth + 1) if node["heapNodeVids"] else "empty"
            return f"heap({len(node['heapNodeVids'])}, top={top_s})"
        if kind == "stl_associative":
            parts = []
            for e in node["entries"][:4]:
                ks = self.format_short(e["keyVid"], depth + 1)
                if "valueVid" in e and e["valueVid"] is not None:
                    vs = self.format_short(e["valueVid"], depth + 1)
                    parts.append(f"{ks}:{vs}")
                else:
                    parts.append(ks)
            suffix = ", …" if len(node["entries"]) > 4 else ""
            return "{" + ", ".join(parts) + suffix + "}"
        if kind == "pair":
            return f"({self.format_short(node['firstVid'], depth + 1)}, {self.format_short(node['secondVid'], depth + 1)})"
        if kind == "struct":
            parts = [f"{k}:{self.format_short(v, depth + 1)}" for k, v in list(node["fields"].items())[:4]]
            suffix = ", …" if len(node["fields"]) > 4 else ""
            return "{" + ", ".join(parts) + suffix + "}"
        if kind == "ndarray":
            dims = "×".join(map(str, node["shape"]))
            return f"ndarray({dims}, {node['dtype']})"
        if kind == "dataframe":
            return f"{node['typeName']}({node['totalRows']}×{node['totalCols']})"
        return str(node)


def _should_keep_var(name: str, val) -> bool:
    if name.startswith("__") or name.startswith("_visualmania"):
        return False
    if isinstance(val, type) or callable(val):
        return False
    if type(val).__name__ == "module":
        return False
    return True


def _compute_diff(prev_globals, prev_stack, next_globals, next_stack):
    diff = {}
    diff["removedGlobals"] = list(prev_globals.keys() - next_globals.keys())
    g_updates = {k: v for k, v in next_globals.items() if prev_globals.get(k) != v}
    if g_updates:
        diff["globalUpdates"] = g_updates

    common_len = 0
    while (
        common_len < len(prev_stack)
        and common_len < len(next_stack)
        and prev_stack[common_len]["frameId"] == next_stack[common_len]["frameId"]
    ):
        common_len += 1

    pop_count = len(prev_stack) - common_len
    if pop_count > 0:
        diff["stackPopCount"] = pop_count

    if len(next_stack) > common_len:
        diff["stackPushedFrames"] = [
            {
                "frameId": f["frameId"],
                "functionName": f["functionName"],
                "callSiteLine": f["callSiteLine"],
                "args": dict(f["args"]),
                "locals": dict(f["locals"]),
                **({"returnValueVid": f["returnValueVid"]} if "returnValueVid" in f else {}),
            }
            for f in next_stack[common_len:]
        ]

    if next_stack and len(next_stack) == common_len:
        pt = prev_stack[common_len - 1]
        nt = next_stack[common_len - 1]
        diff["removedLocals"] = list(pt["locals"].keys() - nt["locals"].keys())
        diff["removedArgs"] = list(pt["args"].keys() - nt["args"].keys())
        arg_upd = {k: v for k, v in nt["args"].items() if pt["args"].get(k) != v}
        if arg_upd:
            diff["topFrameArgUpdates"] = arg_upd
        loc_upd = {k: v for k, v in nt["locals"].items() if pt["locals"].get(k) != v}
        if loc_upd:
            diff["topFrameLocalUpdates"] = loc_upd
        if nt.get("returnValueVid") is not None and pt.get("returnValueVid") != nt.get("returnValueVid"):
            diff["topFrameReturnVid"] = nt["returnValueVid"]

    return diff


def _compute_mutations(pool: _PyValuePool, prev_vars: dict, curr_vars: dict):
    muts = []
    for name, curr_vid in curr_vars.items():
        if name not in prev_vars:
            muts.append(
                {
                    "path": name,
                    "variableName": name,
                    "indices": [],
                    "action": "init",
                    "newSummary": pool.format_short(curr_vid),
                }
            )
            continue
        prev_vid = prev_vars[name]
        if prev_vid == curr_vid:
            continue

        pv = pool.pool[prev_vid]
        cv = pool.pool[curr_vid]

        if pv["kind"] == "array" and cv["kind"] == "array":
            pe = pv["elementVids"]
            ce = cv["elementVids"]
            if len(ce) > len(pe):
                muts.append(
                    {
                        "path": name,
                        "variableName": name,
                        "indices": [len(ce) - 1],
                        "action": "push",
                        "newSummary": pool.format_short(curr_vid),
                    }
                )
            elif len(ce) < len(pe):
                muts.append(
                    {
                        "path": name,
                        "variableName": name,
                        "indices": [],
                        "action": "pop",
                        "oldSummary": pool.format_short(prev_vid),
                        "newSummary": f"size={len(ce)}",
                    }
                )
            else:
                changed = [i for i in range(len(ce)) if pe[i] != ce[i]]
                # Also detect 2D index changes
                if len(changed) == 1:
                    r_idx = changed[0]
                    p_child = pool.pool[pe[r_idx]]
                    c_child = pool.pool[ce[r_idx]]
                    if p_child["kind"] == "array" and c_child["kind"] == "array" and len(p_child["elementVids"]) == len(c_child["elementVids"]):
                        sub_changed = [j for j in range(len(c_child["elementVids"])) if p_child["elementVids"][j] != c_child["elementVids"][j]]
                        if len(sub_changed) == 1:
                            c_idx = sub_changed[0]
                            muts.append(
                                {
                                    "path": f"{name}[{r_idx}][{c_idx}]",
                                    "variableName": name,
                                    "indices": [r_idx, c_idx],
                                    "action": "update",
                                    "oldSummary": pool.format_short(p_child["elementVids"][c_idx]),
                                    "newSummary": pool.format_short(c_child["elementVids"][c_idx]),
                                }
                            )
                            continue
                if len(changed) == 1:
                    idx0 = changed[0]
                    muts.append(
                        {
                            "path": f"{name}[{idx0}]",
                            "variableName": name,
                            "indices": [idx0],
                            "action": "update",
                            "oldSummary": pool.format_short(pe[idx0]),
                            "newSummary": pool.format_short(ce[idx0]),
                        }
                    )
                else:
                    muts.append(
                        {
                            "path": name,
                            "variableName": name,
                            "indices": changed[:8],
                            "action": "update",
                            "oldSummary": pool.format_short(prev_vid),
                            "newSummary": pool.format_short(curr_vid),
                        }
                    )
            continue

        muts.append(
            {
                "path": name,
                "variableName": name,
                "indices": [],
                "action": "update",
                "oldSummary": pool.format_short(prev_vid),
                "newSummary": pool.format_short(curr_vid),
            }
        )
    return muts


def _analyze_ast(tree):
    function_ranges = {}
    heapq_var_names = set()
    memo_return_lines = set()

    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            end_ln = getattr(node, "end_lineno", node.lineno) or node.lineno
            function_ranges[node.name] = {"startLine": node.lineno, "endLine": end_ln}
        elif isinstance(node, ast.Call):
            fn_name = None
            if isinstance(node.func, ast.Attribute) and isinstance(node.func.value, ast.Name):
                if node.func.value.id == "heapq":
                    fn_name = node.func.attr
            elif isinstance(node.func, ast.Name):
                fn_name = node.func.id
            if fn_name in ("heappush", "heappop", "heapify", "heappushpop", "heapreplace"):
                if node.args and isinstance(node.args[0], ast.Name):
                    heapq_var_names.add(node.args[0].id)
        elif isinstance(node, ast.Return) and node.value is not None:
            val = node.value
            if isinstance(val, ast.Subscript) and isinstance(val.value, ast.Name):
                lname = val.value.id.lower()
                if any(k in lname for k in ("memo", "dp", "cache")):
                    memo_return_lines.add(node.lineno)
            elif isinstance(val, ast.Call) and isinstance(val.func, ast.Attribute) and val.func.attr == "get":
                if isinstance(val.func.value, ast.Name):
                    lname = val.func.value.id.lower()
                    if any(k in lname for k in ("memo", "dp", "cache")):
                        memo_return_lines.add(node.lineno)

    return function_ranges, heapq_var_names, memo_return_lines


def _visualmania_run_trace(
    source_code: str,
    stdin_text: str,
    max_steps: int,
    directives_json: str,
    memory_mib: int = 64,
    interactive_mode: bool = False,
    eof_closed: bool = False,
) -> str:
    budget = _Budget(memory_mib)
    memory_limit = False
    start_ms = time.perf_counter()
    directives = json.loads(directives_json) if directives_json else []
    source_lines = source_code.splitlines()

    try:
        tree = ast.parse(source_code, filename="<visualmania>")
        code_obj = compile(tree, "<visualmania>", "exec")
    except SyntaxError as exc:
        return json.dumps(
            {
                "schemaVersion": "2.0.0",
                "language": "python",
                "status": "compile_error",
                "sourceCode": source_code,
                "stdin": stdin_text,
                "fullStdout": "",
                "compileErrors": [
                    {
                        "line": exc.lineno or 1,
                        "column": exc.offset or 1,
                        "severity": "error",
                        "message": exc.msg or str(exc),
                    }
                ],
                "metadata": {
                    "totalSteps": 0,
                    "truncated": False,
                    "executionTimeMs": 0,
                    "interactiveMode": False,
                },
                "directives": directives,
                "detectedViews": [],
                "callGraphNodes": {},
                "functionRanges": {},
                "keyframeInterval": KEYFRAME_INTERVAL,
                "valuePool": [],
                "keyframes": {},
                "steps": [],
            },
            allow_nan=False,
        )

    function_ranges, heapq_var_names, memo_return_lines = _analyze_ast(tree)
    stack_var_names = set()
    for d in directives:
        opts = d.get("options") or {}
        if d.get("type") == "stl_container" and opts.get("container") == "stack":
            stack_var_names.add(d.get("targetVar"))

    heapq_obj_ids = set()
    pool = _PyValuePool(heapq_obj_ids, heapq_var_names, stack_var_names, budget)

    tracking_in = _TrackingStdin(stdin_text, interactive_mode, eof_closed)
    tracking_out = _TrackingStdout(budget)
    orig_stdin, orig_stdout = sys.stdin, sys.stdout
    orig_heappush = heapq.heappush
    orig_heappop = heapq.heappop
    orig_heapify = heapq.heapify
    orig_heappushpop = heapq.heappushpop
    orig_heapreplace = heapq.heapreplace

    def wrapped_heappush(heap, item):
        heapq_obj_ids.add(id(heap))
        return orig_heappush(heap, item)

    def wrapped_heappop(heap):
        heapq_obj_ids.add(id(heap))
        return orig_heappop(heap)

    def wrapped_heapify(x):
        heapq_obj_ids.add(id(x))
        return orig_heapify(x)

    def wrapped_heappushpop(heap, item):
        heapq_obj_ids.add(id(heap))
        return orig_heappushpop(heap, item)

    def wrapped_heapreplace(heap, item):
        heapq_obj_ids.add(id(heap))
        return orig_heapreplace(heap, item)

    safe_builtins = _build_safe_builtins(tracking_in, tracking_out)
    user_globals = {"__name__": "__main__", "__builtins__": safe_builtins}
    active_frames = []
    frame_meta_by_py_id = {}
    pending_line_by_py_id = {}
    call_graph_nodes = {}
    parent_has_children = set()
    steps = []
    keyframes = {}
    seen_var_vids = {}
    _IMMUTABLE_TYPES = (int, float, bool, str, type(None))

    state_ref = {
        "prev_globals": {},
        "prev_stack": [],
        "prev_active_vars": {},
        "prev_stdin_consumed": 0,
        "frame_counter": 0,
        "truncated": False,
        "inter_buf": "",
        "inter_queries": 0,
    }

    interactive_dir = next((d for d in directives if d.get("type") == "interactive"), None)
    interactive_mode = interactive_dir is not None
    if interactive_dir:
        secret_raw = (interactive_dir.get("options") or {}).get("secret", 42)
        max_raw = (interactive_dir.get("options") or {}).get("max_queries", 10)
        if isinstance(secret_raw, bool):
            interactive_secret = 42
        elif isinstance(secret_raw, int):
            interactive_secret = secret_raw
        elif isinstance(secret_raw, str) and re.match(r"^-?\d+$", secret_raw.strip()):
            interactive_secret = int(secret_raw)
        else:
            interactive_secret = 42
        if isinstance(max_raw, bool):
            interactive_max_q = 10
        elif isinstance(max_raw, int) and max_raw >= 0:
            interactive_max_q = max_raw
        elif isinstance(max_raw, str) and re.match(r"^\d+$", max_raw.strip()):
            interactive_max_q = int(max_raw)
        else:
            interactive_max_q = 10
    else:
        interactive_secret = 42
        interactive_max_q = 10
    interactive_log = []

    def snapshot_vars():
        g_vids = {}
        for k, v in user_globals.items():
            if _should_keep_var(k, v):
                vid = pool.serialize(v, k)
                g_vids[k] = vid
                node = pool.pool[vid]
                if node["kind"] != "primitive" or k.lower() in ("mask", "bitmask"):
                    prev_v = seen_var_vids.get(k)
                    if prev_v is None or node["kind"] != "array" or len(node["elementVids"]) >= len(pool.pool[prev_v].get("elementVids", [])):
                        seen_var_vids[k] = vid

        c_stack = []
        top_idx = len(active_frames) - 1
        for f_idx, entry in enumerate(active_frames):
            py_frame = entry["pyFrame"]
            arg_names = entry["argNames"]
            is_top = f_idx == top_idx
            prim_cache = entry.get("_primCache")
            if prim_cache is None:
                prim_cache = {}
                entry["_primCache"] = prim_cache
            args_vids = {}
            locals_vids = {}
            for k, v in py_frame.f_locals.items():
                if not _should_keep_var(k, v):
                    continue
                if not is_top and isinstance(v, _IMMUTABLE_TYPES):
                    cached_entry = prim_cache.get(k)
                    if cached_entry is not None and cached_entry[0] is type(v) and cached_entry[1] == v:
                        vid = cached_entry[2]
                    else:
                        vid = pool.serialize(v, k)
                        prim_cache[k] = (type(v), v, vid)
                else:
                    vid = pool.serialize(v, k)
                    if isinstance(v, _IMMUTABLE_TYPES):
                        prim_cache[k] = (type(v), v, vid)
                if k in arg_names:
                    args_vids[k] = vid
                else:
                    locals_vids[k] = vid
                node = pool.pool[vid]
                if node["kind"] != "primitive":
                    seen_var_vids[k] = vid

            cf = {
                "frameId": entry["frameId"],
                "functionName": entry["functionName"],
                "callSiteLine": entry["callSiteLine"],
                "args": args_vids,
                "locals": locals_vids,
            }
            if entry.get("returnValueVid") is not None:
                cf["returnValueVid"] = entry["returnValueVid"]
            c_stack.append(cf)

        active_vars = dict(g_vids)
        if c_stack:
            active_vars.update(c_stack[-1]["args"])
            active_vars.update(c_stack[-1]["locals"])
        return g_vids, c_stack, active_vars

    def emit_step(line_no: int, event_type: str, narration: dict, milestone=None, stdout_delta: str = "", precomputed=None):
        if len(steps) >= max_steps:
            state_ref["truncated"] = True
            raise _StepLimitExceeded()

        if precomputed is not None:
            g_vids, c_stack, active_vars, muts = precomputed
        else:
            g_vids, c_stack, active_vars = snapshot_vars()
            muts = _compute_mutations(pool, state_ref["prev_active_vars"], active_vars)
        diff = _compute_diff(state_ref["prev_globals"], state_ref["prev_stack"], g_vids, c_stack)

        step_index = len(steps)


        if step_index % KEYFRAME_INTERVAL == 0:
            keyframes[str(step_index)] = {
                "stepIndex": step_index,
                "globals": dict(g_vids),
                "callStack": [
                    {
                        "frameId": f["frameId"],
                        "functionName": f["functionName"],
                        "callSiteLine": f["callSiteLine"],
                        "args": dict(f["args"]),
                        "locals": dict(f["locals"]),
                        **({"returnValueVid": f["returnValueVid"]} if "returnValueVid" in f else {}),
                    }
                    for f in c_stack
                ],
            }

        step = (
            {
                "stepIndex": step_index,
                "line": line_no,
                "nextLine": None,
                "eventType": event_type,
                "diff": diff,
                "mutations": muts,
                "io": {
                    "stdinCharsConsumed": tracking_in.consumed,
                    "stdoutLen": tracking_out.units,
                    "stdoutDelta": stdout_delta,
                },
                "narration": narration,
                **({"milestone": milestone} if milestone else {}),
            }
        )
        budget.record(step)
        if str(step_index) in keyframes:
            budget.record(keyframes[str(step_index)])
        if step_index:
            steps[-1]["nextLine"] = line_no
        steps.append(step)

        state_ref["prev_globals"] = g_vids
        state_ref["prev_stack"] = c_stack
        state_ref["prev_active_vars"] = active_vars
        state_ref["prev_stdin_consumed"] = tracking_in.consumed

    def emit_post_line(line_no: int):
        stdout_delta = tracking_out.pop_delta()
        stdin_delta = tracking_in.consumed - state_ref["prev_stdin_consumed"]
        g_vids, c_stack, active_vars = snapshot_vars()
        muts = _compute_mutations(pool, state_ref["prev_active_vars"], active_vars)
        precomp = (g_vids, c_stack, active_vars, muts)

        if stdout_delta:
            emit_step(
                line_no,
                "io_write",
                {"key": "narr.cout", "params": {"text": json.dumps(stdout_delta)}},
                milestone="output",
                stdout_delta=stdout_delta,
                precomputed=precomp,
            )
            if interactive_mode:
                step_idx = len(steps) - 1
                state_ref["inter_buf"] += stdout_delta
                lines = state_ref["inter_buf"].split("\n")
                missing_flush = tracking_out.unflushed
                trailing = lines.pop()
                if not missing_flush and trailing.strip():
                    lines.append(trailing)
                    state_ref["inter_buf"] = ""
                else:
                    state_ref["inter_buf"] = trailing
                for raw_ln in lines:
                    ln = raw_ln.strip()
                    if not ln:
                        continue
                    if ln.startswith("?"):
                        parts = ln[1:].strip().split()
                        if parts:
                            try:
                                guess = int(parts[0])
                            except ValueError:
                                continue
                            state_ref["inter_queries"] += 1
                            q_idx = state_ref["inter_queries"]
                            interactive_log.append(
                                {
                                    "stepIndex": step_idx,
                                    "direction": "program",
                                    "text": ln,
                                    "queryIndex": q_idx,
                                    "missingFlush": missing_flush,
                                }
                            )
                            if q_idx > interactive_max_q:
                                resp = "QLE"
                                verdict = "QLE"
                            elif guess < interactive_secret:
                                resp = ">"
                                verdict = None
                            elif guess > interactive_secret:
                                resp = "<"
                                verdict = None
                            else:
                                resp = "="
                                verdict = None
                            if not tracking_in.interactive:
                                tracking_in.append_text(resp + "\n")
                                j_entry = {
                                    "stepIndex": step_idx,
                                    "direction": "judge",
                                    "text": resp,
                                    "queryIndex": q_idx,
                                }
                                if verdict:
                                    j_entry["verdict"] = verdict
                                interactive_log.append(j_entry)
                    elif ln.startswith("!"):
                        parts = ln[1:].strip().split()
                        if parts:
                            try:
                                ans_guess = int(parts[0])
                            except ValueError:
                                continue
                            q_idx = state_ref["inter_queries"]
                            interactive_log.append(
                                {
                                    "stepIndex": step_idx,
                                    "direction": "program",
                                    "text": ln,
                                    "queryIndex": q_idx,
                                    "missingFlush": missing_flush,
                                }
                            )
                            if not tracking_in.interactive:
                                if q_idx > interactive_max_q:
                                    verdict = "QLE"
                                    j_txt = "Query Limit Exceeded"
                                elif ans_guess == interactive_secret:
                                    verdict = "AC"
                                    j_txt = "Accepted"
                                else:
                                    verdict = "WA"
                                    j_txt = "Wrong Answer"
                                interactive_log.append(
                                    {
                                        "stepIndex": step_idx,
                                        "direction": "judge",
                                        "text": j_txt,
                                        "queryIndex": q_idx,
                                        "verdict": verdict,
                                    }
                                )
            return
        if stdin_delta > 0:
            summary = ", ".join(f"{m['path']} = {m['newSummary']}" for m in muts) or "stdin"
            emit_step(
                line_no,
                "io_read",
                {"key": "narr.cinRead", "params": {"summary": summary}},
                precomputed=precomp,
            )
            return
        if muts:
            if all(m["action"] == "init" for m in muts):
                summary = ", ".join(f"{m['variableName']} = {m['newSummary']}" for m in muts)
                emit_step(line_no, "line", {"key": "narr.init", "params": {"summary": summary}}, precomputed=precomp)
            else:
                summary = ", ".join(
                    f"{m['path']}: {m['oldSummary']} -> {m['newSummary']}" if m.get("oldSummary") else f"{m['path']}: {m['newSummary']}"
                    for m in muts
                )
                emit_step(line_no, "line", {"key": "narr.expr", "params": {"summary": summary}}, precomputed=precomp)
            return

        code_txt = source_lines[line_no - 1].strip() if 1 <= line_no <= len(source_lines) else ""
        emit_step(line_no, "line", {"key": "narr.pyExec", "params": {"code": code_txt}}, precomputed=precomp)

    def trace_fn(frame, event, arg):
        if frame.f_code.co_filename != "<visualmania>":
            return None
        if event == "line":
            tracking_in.current_line = frame.f_lineno or 1
        fn_name = frame.f_code.co_name
        if fn_name in ("<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>", "<lambda>"):
            return None

        py_id = id(frame)

        if event == "call":
            pending_line_by_py_id[py_id] = None
            if fn_name == "<module>":
                return trace_fn

            state_ref["frame_counter"] += 1
            frame_id = f"f_{state_ref['frame_counter']}"
            parent_frame_id = None
            back = frame.f_back
            while back is not None:
                b_meta = frame_meta_by_py_id.get(id(back))
                if b_meta is not None:
                    parent_frame_id = b_meta["frameId"]
                    break
                back = back.f_back

            arg_count = frame.f_code.co_argcount + frame.f_code.co_kwonlyargcount
            arg_names = set(frame.f_code.co_varnames[:arg_count])
            ordered_args = list(frame.f_code.co_varnames[:arg_count])
            args_summary_parts = []
            for a_name in ordered_args:
                if a_name in frame.f_locals:
                    a_vid = pool.serialize(frame.f_locals[a_name], a_name)
                    args_summary_parts.append(f"{a_name}={pool.format_short(a_vid)}")
            args_summary = ", ".join(args_summary_parts)

            call_site_line = frame.f_back.f_lineno if (frame.f_back and frame.f_back.f_code.co_filename == "<visualmania>") else None

            if parent_frame_id is not None:
                parent_has_children.add(parent_frame_id)

            call_graph_nodes[frame_id] = {
                "frameId": frame_id,
                "parentFrameId": parent_frame_id,
                "functionName": fn_name,
                "argsSummary": args_summary,
                "createdAtStep": len(steps),
                "returnedAtStep": None,
                "outcome": "normal",
            }

            meta = {
                "frameId": frame_id,
                "functionName": fn_name,
                "callSiteLine": call_site_line,
                "pyFrame": frame,
                "argNames": arg_names,
            }
            frame_meta_by_py_id[py_id] = meta
            active_frames.append(meta)

            emit_step(
                frame.f_lineno,
                "call",
                {"key": "narr.call", "params": {"fn": fn_name, "args": args_summary}},
                milestone="call",
            )
            return trace_fn

        if event == "line":
            prev_ln = pending_line_by_py_id.get(py_id)
            if prev_ln is not None:
                emit_post_line(prev_ln)
            pending_line_by_py_id[py_id] = frame.f_lineno
            return trace_fn

        if event == "return":
            prev_ln = pending_line_by_py_id.pop(py_id, None)
            if fn_name == "<module>":
                if prev_ln is not None:
                    emit_post_line(prev_ln)
                return None

            meta = frame_meta_by_py_id.pop(py_id, None)
            if meta is not None:
                ret_line = prev_ln or frame.f_lineno
                ret_vid = pool.serialize(arg, "")
                ret_short = pool.format_short(ret_vid)
                meta["returnValueVid"] = ret_vid
                cg = call_graph_nodes.get(meta["frameId"])
                if cg is not None:
                    cg["returnedAtStep"] = len(steps)
                    cg["returnValueSummary"] = "void" if arg is None else ret_short
                    if meta["frameId"] not in parent_has_children:
                        cg["outcome"] = "memo_hit" if ret_line in memo_return_lines else "base_case"

                if arg is None:
                    narr = {"key": "narr.returnVoid", "params": {"fn": fn_name}}
                else:
                    narr = {"key": "narr.returnVal", "params": {"fn": f"{fn_name}()", "val": ret_short}}

                emit_step(ret_line, "return", narr, milestone="return")
                if active_frames and active_frames[-1]["frameId"] == meta["frameId"]:
                    active_frames.pop()
                else:
                    active_frames[:] = [f for f in active_frames if f["frameId"] != meta["frameId"]]
            return None

        return trace_fn

    runtime_error = None
    stdin_wait = None
    orig_recursion_limit = sys.getrecursionlimit()
    orig_modules = set(sys.modules.keys())
    try:
        budget.charge(2 * (_utf16(source_code) + _utf16(stdin_text)))
        sys.stdin = tracking_in
        sys.stdout = tracking_out
        heapq.heappush = wrapped_heappush
        heapq.heappop = wrapped_heappop
        heapq.heapify = wrapped_heapify
        heapq.heappushpop = wrapped_heappushpop
        heapq.heapreplace = wrapped_heapreplace
        sys.settrace(trace_fn)
        exec(code_obj, user_globals, user_globals)
    except (_MemoryLimit, MemoryError):
        memory_limit = True
        state_ref["truncated"] = True
        keyframes.pop(str(len(steps)), None)
    except _StdinWait as exc:
        stdin_wait = {
            "line": exc.line or 1,
            "targetName": "stdin",
        }
    except _StepLimitExceeded:
        state_ref["truncated"] = True
    except SystemExit as exc:
        code_val = exc.code
        if code_val not in (None, 0):
            err_line = 1
            tb_entries = traceback.extract_tb(exc.__traceback__)
            for entry in reversed(tb_entries):
                if entry.filename == "<visualmania>":
                    err_line = entry.lineno or 1
                    break
            runtime_error = {
                "stepIndex": len(steps),
                "line": err_line,
                "signal": "SystemExit",
                "message": f"SystemExit: {code_val}",
            }
    except Exception as exc:
        err_line = 1
        tb_entries = traceback.extract_tb(exc.__traceback__)
        for entry in reversed(tb_entries):
            if entry.filename == "<visualmania>":
                err_line = entry.lineno or 1
                break
        runtime_error = {
            "stepIndex": len(steps),
            "line": err_line,
            "signal": type(exc).__name__,
            "message": f"{type(exc).__name__}: {exc}",
        }
    finally:
        sys.settrace(None)
        sys.stdin = orig_stdin
        sys.stdout = orig_stdout
        heapq.heappush = orig_heappush
        heapq.heappop = orig_heappop
        heapq.heapify = orig_heapify
        heapq.heappushpop = orig_heappushpop
        heapq.heapreplace = orig_heapreplace
        try:
            sys.setrecursionlimit(orig_recursion_limit)
        except Exception:
            pass
        _keep_warm = ("numpy", "pandas", "dateutil", "pytz", "six", "packaging")
        for mod_name in list(sys.modules.keys()):
            if mod_name not in orig_modules:
                if mod_name.split(".", 1)[0] not in _keep_warm:
                    sys.modules.pop(mod_name, None)

    detected_views = []
    used_targets = set()
    aux_keys = ("dist", "visited", "vis", "lazy", "rank", "size", "mst", "indeg", "rows", "cols", "left", "right", "next", "end", "is_end")
    for d in directives:
        tvar = d.get("targetVar")
        if not tvar:
            continue
        opts = d.get("options") or {}
        detected_views.append(
            {
                "id": d["id"],
                "type": d["type"],
                "confidence": 1.0,
                "primaryVars": [tvar],
                "options": opts,
                "title": tvar,
            }
        )
        used_targets.add(tvar)
        for ak in aux_keys:
            ov = opts.get(ak)
            if isinstance(ov, str):
                used_targets.add(ov)

    has_hero_directive = any(
        d.get("type") in ("graph", "dp_table", "segment_tree", "ufds", "grid_maze", "tree_list", "trie", "dataframe") for d in directives
    )
    if not has_hero_directive:
        recursive_fns = set()
        for cg in call_graph_nodes.values():
            p_id = cg.get("parentFrameId")
            if p_id and call_graph_nodes.get(p_id, {}).get("functionName") == cg["functionName"]:
                recursive_fns.add(cg["functionName"])
        for fn_name in sorted(recursive_fns):
            if fn_name not in used_targets:
                detected_views.append(
                    {
                        "id": f"auto_rec_{fn_name}",
                        "type": "recursion_tree",
                        "confidence": 0.98,
                        "primaryVars": [fn_name],
                        "options": {},
                        "title": f"{fn_name}()",
                    }
                )
                used_targets.add(fn_name)

    grid_var_names = frozenset({
        "maze", "board", "tablero", "bosque", "forest", "mapa", "map",
        "cuadricula", "grid", "campo", "field", "laberinto", "lab",
        "matriz", "matrix", "mat", "terreno", "ciudad", "city",
        "isla", "island", "plano", "canvas", "mundo", "world",
        "sala", "room", "nivel", "level", "arena", "juego", "game",
    })
    numeric_maze_names = frozenset({"maze", "board", "laberinto", "tablero"})
    non_grid_var_names = frozenset({
        "word", "words", "palabra", "palabras", "name", "names",
        "nombre", "nombres", "str", "strs", "string", "strings",
        "dict", "diccionario", "key", "keys", "queries", "cmd", "cmds",
        "command", "commands", "token", "tokens", "line", "lines",
        "linea", "lineas", "ans", "res", "result", "out", "output", "trie",
    })
    grid_symbols = set("#.@*+-_?")

    mutated_2d_vars = set()
    for st in steps:
        for m in st.get("mutations") or ():
            if len(m.get("indices") or ()) >= 2:
                mutated_2d_vars.add(m.get("variableName"))

    def _is_char_grid_array(vname, arr_node):
        lname_local = vname.lower()
        if lname_local in non_grid_var_names:
            return False
        row_vids = arr_node.get("elementVids") or ()
        if not row_vids:
            return False
        is_named = lname_local in grid_var_names
        first_row = pool.pool[row_vids[0]]
        if first_row["kind"] == "primitive" and first_row.get("typeName") == "str":
            rows = []
            for rv_id in row_vids:
                rv = pool.pool[rv_id]
                if rv["kind"] != "primitive" or rv.get("typeName") != "str":
                    return False
                rows.append(str(rv.get("value") or ""))
            non_empty = [r for r in rows if len(r) > 0]
            if not non_empty:
                return is_named
            cols = len(non_empty[0])
            if not all(len(r) == cols for r in non_empty):
                return False
            if is_named:
                return cols >= 1 and (len(rows) >= 2 or cols >= 2)
            if len(non_empty) < 2 or cols < 2:
                return False
            if vname in mutated_2d_vars:
                return True
            distinct = set()
            has_sym = False
            all_digits = True
            all_upper_or_sym = True
            has_lower = False
            for r in non_empty:
                for ch in r:
                    distinct.add(ch)
                    if ch in grid_symbols:
                        has_sym = True
                    if not ("0" <= ch <= "9"):
                        all_digits = False
                    if "a" <= ch <= "z":
                        has_lower = True
                        all_upper_or_sym = False
                    elif not (("A" <= ch <= "Z") or ("0" <= ch <= "9") or ch in grid_symbols or ch == " "):
                        all_upper_or_sym = False
            if has_sym:
                return True
            if all_digits and len(distinct) <= 10:
                return True
            if all_upper_or_sym and not has_lower and len(distinct) <= 8 and len(non_empty) * cols >= 6:
                return True
            return False
        if first_row["kind"] == "array":
            non_empty_rows = 0
            max_cols = 0
            for rv_id in row_vids:
                rv = pool.pool[rv_id]
                if rv["kind"] != "array":
                    return False
                cell_vids = rv.get("elementVids") or ()
                if cell_vids:
                    non_empty_rows += 1
                    if len(cell_vids) > max_cols:
                        max_cols = len(cell_vids)
                for cv_id in cell_vids:
                    cv = pool.pool[cv_id]
                    if cv["kind"] != "primitive" or cv.get("typeName") != "str" or len(str(cv.get("value") or "")) > 1:
                        return False
            if non_empty_rows == 0:
                return is_named
            return is_named or (non_empty_rows >= 2 and max_cols >= 2)
        return False

    for var_name, vid in seen_var_vids.items():
        if var_name in used_targets:
            continue
        node = pool.pool[vid]
        if node["kind"] == "array":
            lname = var_name.lower()
            is_2d = bool(node.get("is2D"))
            if is_2d and lname == "trie":
                vtype, vopts, conf = "trie", {}, 0.94
            elif _is_char_grid_array(var_name, node) or (is_2d and lname in numeric_maze_names):
                vtype, vopts, conf = "grid_maze", {}, 0.93
            elif is_2d and lname in ("dp", "lcs", "grid"):
                vtype, vopts, conf = "dp_table", {}, 0.92
            elif is_2d and lname in ("adj", "graph", "g"):
                vtype, vopts, conf = "graph", {}, 0.92
            elif not is_2d and lname in ("parent", "par", "dsu"):
                vtype, vopts, conf = "ufds", {}, 0.9
            elif not is_2d and lname in ("bit", "fenwick"):
                vtype, vopts, conf = "segment_tree", {"mode": "fenwick"}, 0.9
            elif not is_2d and lname in ("is_prime", "sieve", "criba", "prime", "primes", "primo", "primos"):
                vtype, vopts, conf = "math_sieve", {"mode": "sieve"}, 0.9
            else:
                vtype, vopts, conf = "array_pointers", {}, 0.85
            detected_views.append(
                {
                    "id": f"auto_arr_{var_name}",
                    "type": vtype,
                    "confidence": conf,
                    "primaryVars": [var_name],
                    "options": vopts,
                    "title": var_name,
                }
            )
            used_targets.add(var_name)
        elif node["kind"] == "primitive" and var_name.lower() in ("mask", "bitmask"):
            detected_views.append(
                {
                    "id": f"auto_mask_{var_name}",
                    "type": "bitmask",
                    "confidence": 0.88,
                    "primaryVars": [var_name],
                    "options": {},
                    "title": var_name,
                }
            )
            used_targets.add(var_name)
        elif node["kind"] in ("dataframe", "ndarray"):
            detected_views.append(
                {
                    "id": f"auto_df_{var_name}",
                    "type": "dataframe",
                    "confidence": 0.95,
                    "primaryVars": [var_name],
                    "options": {},
                    "title": var_name,
                }
            )
            used_targets.add(var_name)
        elif node["kind"] in ("stl_linear", "stl_heap", "stl_associative"):
            detected_views.append(
                {
                    "id": f"auto_stl_{var_name}",
                    "type": "stl_container",
                    "confidence": 0.9,
                    "primaryVars": [var_name],
                    "options": {},
                    "title": var_name,
                }
            )
            used_targets.add(var_name)

    status = (
        "waiting_for_input" if stdin_wait is not None else "memory_limit_exceeded"
        if memory_limit else "runtime_error"
        if runtime_error is not None
        else "step_limit_exceeded"
        if state_ref["truncated"]
        else "ok"
    )

    return json.dumps(
        {
            "schemaVersion": "2.0.0",
            "language": "python",
            "status": status,
            "sourceCode": source_code,
            "stdin": stdin_text,
            "fullStdout": tracking_out.full,
            "runtimeError": runtime_error,
            **({"stdinRequest": stdin_wait} if stdin_wait is not None else {}),
            "metadata": {
                "totalSteps": len(steps),
                "truncated": state_ref["truncated"],
                "executionTimeMs": int(round((time.perf_counter() - start_ms) * 1000)),
                "interactiveMode": interactive_mode,
            },
            "directives": directives,
            "detectedViews": detected_views,
            "callGraphNodes": call_graph_nodes,
            "functionRanges": function_ranges,
            "keyframeInterval": KEYFRAME_INTERVAL,
            "valuePool": pool.pool,
            "keyframes": keyframes,
            "steps": steps,
            **({"interactiveLog": interactive_log} if interactive_mode else {}),
        },
        allow_nan=False,
    )
