import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/engines/python"))
from tracer import _visualmania_run_trace

if __name__ == "__main__":
    print(_visualmania_run_trace(*json.load(sys.stdin)))
