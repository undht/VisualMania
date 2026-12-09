import type { CpPreset } from './cppPresets';

export const PYTHON_CP_PRESETS: CpPreset[] = [
  {
    id: 'fib_memo',
    titleKey: 'presets.fib_memo_title',
    descKey: 'presets.fib_memo_desc',
    stdin: '5',
    code: `# @viz recursion(fib, memo=memo)
memo = [-1] * 10

def fib(n):
    if n <= 1:
        return n
    if memo[n] != -1:
        return memo[n]
    left = fib(n - 1)
    right = fib(n - 2)
    memo[n] = left + right
    return memo[n]

n = int(input())
ans = fib(n)
print(f"fib({n}) = {ans}")`,
  },
  {
    id: 'sliding_window',
    titleKey: 'presets.sliding_window_title',
    descKey: 'presets.sliding_window_desc',
    stdin: '6 9\n2 4 1 3 5 2',
    code: `n, K = map(int, input().split())
# @viz array(a, pointers=[l, r], window=[l, r])
a = list(map(int, input().split()))

l = 0
total = 0
best = 0
for r in range(n):
    total += a[r]
    while total > K and l <= r:
        total -= a[l]
        l += 1
    length = r - l + 1
    if length > best:
        best = length

print(f"Max Length = {best}")`,
  },
  {
    id: 'binary_search',
    titleKey: 'presets.binary_search_title',
    descKey: 'presets.binary_search_desc',
    stdin: '8 14\n2 5 8 12 14 19 23 30',
    code: `n, target = map(int, input().split())
# @viz bsearch(a, low=lo, high=hi, mid=mid)
a = list(map(int, input().split()))

lo = 0
hi = n - 1
ans = n
while lo <= hi:
    mid = lo + (hi - lo) // 2
    if a[mid] >= target:
        ans = mid
        hi = mid - 1
    else:
        lo = mid + 1

print(f"Lower bound index: {ans}")`,
  },
  {
    id: 'monotonic_stack',
    titleKey: 'presets.monotonic_stack_title',
    descKey: 'presets.monotonic_stack_desc',
    stdin: '6\n4 2 6 3 8 5',
    code: `n = int(input())
# @viz array(h, pointers=[i], style="bars")
h = list(map(int, input().split()))

nge = [-1] * n
# @viz stl(st, container="stack")
st = []

for i in range(n):
    while st and h[st[-1]] < h[i]:
        idx = st.pop()
        nge[idx] = h[i]
    st.append(i)

print(" ".join(map(str, nge)))`,
  },
  {
    id: 'stl_showcase',
    titleKey: 'presets.stl_showcase_title',
    descKey: 'presets.stl_showcase_desc',
    stdin: '6\n5 2 8 2 9 5',
    code: `import heapq
from collections import deque

n = int(input())
nums = list(map(int, input().split()))

pq = []
q = deque()
freq = {}
seen = set()

for x in nums:
    heapq.heappush(pq, x)
    q.append(x)
    freq[x] = freq.get(x, 0) + 1
    seen.add(x)

smallest = heapq.heappop(pq)
first_in = q.popleft()

print(f"Min={smallest} First={first_in}")`,
  },
  {
    id: 'dijkstra_graph',
    titleKey: 'presets.dijkstra_graph_title',
    descKey: 'presets.dijkstra_graph_desc',
    stdin: '5 6\n0 1 2\n0 2 5\n1 2 1\n1 3 4\n2 4 3\n3 4 1',
    code: `import heapq

n, m = map(int, input().split())
# @viz graph(adj, dist=dist, visited=vis, directed=True)
adj = [[] for _ in range(n)]
for _ in range(m):
    u, v, w = map(int, input().split())
    adj[u].append((v, w))

dist = [10**9] * n
vis = [0] * n
pq = []

dist[0] = 0
heapq.heappush(pq, (0, 0))

while pq:
    d, u = heapq.heappop(pq)
    if vis[u]:
        continue
    vis[u] = 1
    for v, w in adj[u]:
        if dist[u] + w < dist[v]:
            dist[v] = dist[u] + w
            heapq.heappush(pq, (dist[v], v))

print(f"dist[4]={dist[4]}")`,
  },
  {
    id: 'kruskal_ufds',
    titleKey: 'presets.kruskal_ufds_title',
    descKey: 'presets.kruskal_ufds_desc',
    stdin: '5 6\n0 1 4\n0 2 2\n1 2 1\n1 3 5\n2 4 3\n3 4 2',
    code: `n, m = map(int, input().split())
# @viz graph(edges, format="edges", n=n, mst=mst)
edges = []
for _ in range(m):
    u, v, w = map(int, input().split())
    edges.append([u, v, w])
edges.sort(key=lambda e: e[2])

# @viz ufds(parent, rank=rk)
parent = list(range(n))
rk = [0] * n

def find_root(x):
    if parent[x] == x:
        return x
    parent[x] = find_root(parent[x])
    return parent[x]

mst = []
total = 0
for i in range(m):
    ru = find_root(edges[i][0])
    rv = find_root(edges[i][1])
    if ru != rv:
        if rk[ru] < rk[rv]:
            ru, rv = rv, ru
        parent[rv] = ru
        if rk[ru] == rk[rv]:
            rk[ru] += 1
        mst.append(i)
        total += edges[i][2]

print(f"MST={total}")`,
  },
  {
    id: 'dp_knapsack',
    titleKey: 'presets.dp_knapsack_title',
    descKey: 'presets.dp_knapsack_desc',
    stdin: '',
    code: `n, W = 4, 6
wt = [2, 3, 4, 2]
val = [3, 4, 5, 2]
# @viz dp(dp, rows=wt, transition="knapsack")
dp = [[0] * (W + 1) for _ in range(n + 1)]

for i in range(1, n + 1):
    for w in range(W + 1):
        dp[i][w] = dp[i - 1][w]
        if w >= wt[i - 1]:
            dp[i][w] = max(dp[i][w], dp[i - 1][w - wt[i - 1]] + val[i - 1])

print(f"Best={dp[n][W]}")`,
  },
  {
    id: 'segtree_lazy',
    titleKey: 'presets.segtree_lazy_title',
    descKey: 'presets.segtree_lazy_desc',
    stdin: '',
    code: `n = 4
a = [1, 3, 5, 7]
# @viz segtree(tree, n=n, lazy=lazy)
tree = [0] * 16
lazy = [0] * 16

def build(node, l, r):
    if l == r:
        tree[node] = a[l]
        return
    mid = (l + r) // 2
    build(node * 2, l, mid)
    build(node * 2 + 1, mid + 1, r)
    tree[node] = tree[node * 2] + tree[node * 2 + 1]

def push_down(node, l, r):
    if lazy[node] != 0 and l != r:
        mid = (l + r) // 2
        lazy[node * 2] += lazy[node]
        lazy[node * 2 + 1] += lazy[node]
        tree[node * 2] += lazy[node] * (mid - l + 1)
        tree[node * 2 + 1] += lazy[node] * (r - mid)
        lazy[node] = 0

def update(node, l, r, ql, qr, v):
    if ql > r or qr < l:
        return
    if ql <= l and r <= qr:
        tree[node] += v * (r - l + 1)
        lazy[node] += v
        return
    push_down(node, l, r)
    mid = (l + r) // 2
    update(node * 2, l, mid, ql, qr, v)
    update(node * 2 + 1, mid + 1, r, ql, qr, v)
    tree[node] = tree[node * 2] + tree[node * 2 + 1]

def query(node, l, r, ql, qr):
    if ql > r or qr < l:
        return 0
    if ql <= l and r <= qr:
        return tree[node]
    push_down(node, l, r)
    mid = (l + r) // 2
    return query(node * 2, l, mid, ql, qr) + query(node * 2 + 1, mid + 1, r, ql, qr)

build(1, 0, n - 1)
update(1, 0, n - 1, 1, 2, 10)
ans = query(1, 0, n - 1, 1, 3)
print(f"Sum[1..3]={ans}")`,
  },
  {
    id: 'fenwick_bit',
    titleKey: 'presets.fenwick_bit_title',
    descKey: 'presets.fenwick_bit_desc',
    stdin: '',
    code: `n = 6
# @viz fenwick(bit, n=n)
bit = [0] * (n + 1)

def add(idx, val):
    while idx <= n:
        bit[idx] += val
        idx += idx & (-idx)

def prefix_sum(idx):
    s = 0
    while idx > 0:
        s += bit[idx]
        idx -= idx & (-idx)
    return s

vals = [2, 1, 4, 3, 5, 2]
for i in range(n):
    add(i + 1, vals[i])
ans = prefix_sum(5)
print(f"Pref[1..5]={ans}")`,
  },
  {
    id: 'bitmask_subsets',
    titleKey: 'presets.bitmask_subsets_title',
    descKey: 'presets.bitmask_subsets_desc',
    stdin: '',
    code: `# @viz bitmask(mask, width=4, items=items)
items = [3, 5, 7, 11]
n = 4
best_sum = 0
for mask in range(1 << n):
    cur = 0
    for b in range(n):
        if mask & (1 << b):
            cur += items[b]
    if cur <= 18 and cur > best_sum:
        best_sum = cur
print(f"Best={best_sum}")`,
  },
  {
    id: 'interactive_guess',
    titleKey: 'presets.interactive_guess_title',
    descKey: 'presets.interactive_guess_desc',
    stdin: '',
    code: `# @viz interactive(judge, secret=37, max_queries=10)
lo, hi = 1, 64
ans = -1
while lo <= hi:
    mid = (lo + hi) // 2
    print(f"? {mid}", flush=True)
    resp = input().strip()
    if resp == "=":
        ans = mid
        break
    elif resp == ">":
        lo = mid + 1
    else:
        hi = mid - 1
print(f"! {ans}", flush=True)`,
  },
  {
    id: 'sieve_primes',
    titleKey: 'presets.sieve_primes_title',
    descKey: 'presets.sieve_primes_desc',
    stdin: '',
    code: `# @viz sieve(is_prime)
n = 20
is_prime = [1] * (n + 1)
is_prime[0] = 0
is_prime[1] = 0
p = 2
while p * p <= n:
    if is_prime[p]:
        for m in range(p * p, n + 1, p):
            is_prime[m] = 0
    p += 1
cnt = sum(is_prime)
print(f"Primes={cnt}")`,
  },
  {
    id: 'grid_bfs',
    titleKey: 'presets.grid_bfs_title',
    descKey: 'presets.grid_bfs_desc',
    stdin: '',
    code: `from collections import deque

# @viz grid(maze, dist=dist)
maze = [
    "S.#..",
    "..#..",
    ".#..#",
    "....E",
]
R, C = 4, 5
dist = [[-1] * C for _ in range(R)]
q = deque([(0, 0)])
dist[0][0] = 0
dirs = [(-1, 0), (1, 0), (0, -1), (0, 1)]
while q:
    r, c = q.popleft()
    for dr, dc in dirs:
        nr, nc = r + dr, c + dc
        if 0 <= nr < R and 0 <= nc < C and maze[nr][nc] != "#" and dist[nr][nc] == -1:
            dist[nr][nc] = dist[r][c] + 1
            q.append((nr, nc))
print(f"Dist={dist[3][4]}")`,
  },
  {
    id: 'binary_tree',
    titleKey: 'presets.binary_tree_title',
    descKey: 'presets.binary_tree_desc',
    stdin: '',
    code: `class Node:
    def __init__(self, val, left, right):
        self.val = val
        self.left = left
        self.right = right

# @viz tree(nodes, root=0)
nodes = [
    Node(10, 1, 2),
    Node(5, 3, 4),
    Node(15, -1, 5),
    Node(2, -1, -1),
    Node(7, -1, -1),
    Node(20, -1, -1),
]
order = []

def inorder(u):
    if u == -1:
        return
    inorder(nodes[u].left)
    order.append(nodes[u].val)
    inorder(nodes[u].right)

inorder(0)
print(" ".join(map(str, order)))`,
  },
  {
    id: 'trie_words',
    titleKey: 'presets.trie_words_title',
    descKey: 'presets.trie_words_desc',
    stdin: '',
    code: `# @viz trie(trie, end=is_end)
trie = [{}]
is_end = [0]
words = ["cat", "car", "dog"]
for w in words:
    cur = 0
    for ch in w:
        if ch not in trie[cur]:
            trie[cur][ch] = len(trie)
            trie.append({})
            is_end.append(0)
        cur = trie[cur][ch]
    is_end[cur] = 1
print(f"Nodes={len(trie)}")`,
  },
];
export const PYTHON_DS_PRESETS: CpPreset[] = [
  {
    id: 'np_broadcast_matrix',
    category: 'ds',
    titleKey: 'presets.np_broadcast_matrix_title',
    descKey: 'presets.np_broadcast_matrix_desc',
    stdin: '',
    code: `import numpy as np

A = np.array([[1, 2, 3], [4, 5, 6]], dtype=float)
bias = np.array([10.0, 20.0, 30.0])
shifted = A + bias
weights = np.array([[1.0, 0.5], [0.0, 1.0], [2.0, -1.0]])
proj = shifted @ weights
high = proj[proj > 40]
print(f"Shape={proj.shape} High={high.tolist()}")`,
  },
  {
    id: 'np_mask_normalize',
    category: 'ds',
    titleKey: 'presets.np_mask_normalize_title',
    descKey: 'presets.np_mask_normalize_desc',
    stdin: '',
    code: `import numpy as np

scores = np.array([[72.0, 88.0, 95.0], [60.0, 45.0, 81.0], [90.0, 77.0, 68.0]])
clipped = np.where(scores < 60.0, 60.0, scores)
mean = clipped.mean()
std = clipped.std()
zscores = np.round((clipped - mean) / std, 2)
passing = clipped >= 80.0
print(f"Mean={mean:.1f} Passing={int(passing.sum())}")`,
  },
  {
    id: 'pd_cleaning_pipeline',
    category: 'ds',
    titleKey: 'presets.pd_cleaning_pipeline_title',
    descKey: 'presets.pd_cleaning_pipeline_desc',
    stdin: '',
    code: `import io
import pandas as pd

csv_data = """city,temp,humidity
Madrid,28.0,35
Valencia,,68
Bilbao,19.5,82
Sevilla,34.0,
"""
df = pd.read_csv(io.StringIO(csv_data))
df["temp"] = df["temp"].fillna(df["temp"].mean())
df["humidity"] = df["humidity"].fillna(df["humidity"].median())
df["comfort"] = (df["temp"] - 0.1 * df["humidity"]).round(1)
df = df.sort_values("comfort", ascending=False).reset_index(drop=True)
print(df[["city", "comfort"]].to_string(index=False))`,
  },
  {
    id: 'pd_groupby_merge',
    category: 'ds',
    titleKey: 'presets.pd_groupby_merge_title',
    descKey: 'presets.pd_groupby_merge_desc',
    stdin: '',
    code: `import pandas as pd

sales = pd.DataFrame({
    "dept": ["AI", "AI", "Web", "Web", "Data"],
    "revenue": [120, 180, 90, 110, 150],
    "units": [4, 6, 3, 5, 5],
})
summary = sales.groupby("dept", as_index=False).agg(
    total_rev=("revenue", "sum"),
    avg_units=("units", "mean"),
)
targets = pd.DataFrame({"dept": ["AI", "Web", "Data"], "goal": [250, 220, 140]})
report = pd.merge(summary, targets, on="dept")
report["met_goal"] = report["total_rev"] >= report["goal"]
print(report[["dept", "total_rev", "met_goal"]].to_string(index=False))`,
  },
  {
    id: 'np_3d_tensor_ops',
    category: 'ds',
    titleKey: 'presets.np_3d_tensor_ops_title',
    descKey: 'presets.np_3d_tensor_ops_desc',
    stdin: '',
    code: `import numpy as np

# Tensor 3D (3 capas x 3 filas x 4 columnas)
tensor = np.arange(-18, 18, dtype=float).reshape(3, 3, 4)
centered = tensor - tensor.mean()
layer_avg = centered.mean(axis=0).round(2)
col_profile = layer_avg.sum(axis=0).round(2)
positive_mask = layer_avg > 0
print(f"Tensor={tensor.shape} Profile={col_profile.tolist()}")`,
  },
  {
    id: 'pd_pivot_timeseries',
    category: 'ds',
    titleKey: 'presets.pd_pivot_timeseries_title',
    descKey: 'presets.pd_pivot_timeseries_desc',
    stdin: '',
    code: `import pandas as pd

orders = pd.DataFrame({
    "day": ["Mon", "Mon", "Tue", "Tue", "Wed", "Wed"],
    "channel": ["Web", "App", "Web", "App", "Web", "App"],
    "sales": [140, 95, 160, 120, 130, 175],
})
pivot = orders.pivot_table(index="day", columns="channel", values="sales", aggfunc="sum")
pivot["Total"] = pivot["App"] + pivot["Web"]
pivot["CumSales"] = pivot["Total"].cumsum()
top_days = pivot["Total"] >= 260
print(pivot.to_string())`,
  },
];

export const PYTHON_PRESETS: CpPreset[] = [...PYTHON_CP_PRESETS, ...PYTHON_DS_PRESETS];
