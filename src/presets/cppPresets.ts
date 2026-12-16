export interface CpPreset {
  id: string;
  titleKey: string;
  descKey: string;
  stdin: string;
  code: string;
  category?: 'cp' | 'ds';
}

export const CPP_PRESETS: CpPreset[] = [
  {
    id: 'fib_memo',
    titleKey: 'presets.fib_memo_title',
    descKey: 'presets.fib_memo_desc',
    stdin: '5',
    code: `#include <bits/stdc++.h>
using namespace std;

// @viz recursion(fib, memo=memo)
vector<int> memo(10, -1);

int fib(int n) {
    if (n <= 1) {
        return n;
    }
    if (memo[n] != -1) {
        return memo[n];
    }
    int left = fib(n - 1);
    int right = fib(n - 2);
    memo[n] = left + right;
    return memo[n];
}

int main() {
    int n;
    cin >> n;
    int ans = fib(n);
    cout << "fib(" << n << ") = " << ans << endl;
    return 0;
}`,
  },
  {
    id: 'sliding_window',
    titleKey: 'presets.sliding_window_title',
    descKey: 'presets.sliding_window_desc',
    stdin: '6 9\n2 4 1 3 5 2',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n, K;
    cin >> n >> K;
    // @viz array(a, pointers=[l, r], window=[l, r])
    vector<int> a(n);
    for (int i = 0; i < n; i++) {
        cin >> a[i];
    }

    int l = 0, sum = 0, best = 0;
    for (int r = 0; r < n; r++) {
        sum += a[r];
        while (sum > K && l <= r) {
            sum -= a[l];
            l++;
        }
        int len = r - l + 1;
        if (len > best) {
            best = len;
        }
    }
    cout << "Max Length = " << best << endl;
    return 0;
}`,
  },
  {
    id: 'binary_search',
    titleKey: 'presets.binary_search_title',
    descKey: 'presets.binary_search_desc',
    stdin: '8 14\n2 5 8 12 14 19 23 30',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n, target;
    cin >> n >> target;
    // @viz bsearch(a, low=lo, high=hi, mid=mid)
    vector<int> a(n);
    for (int i = 0; i < n; i++) {
        cin >> a[i];
    }

    int lo = 0, hi = n - 1, ans = n;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (a[mid] >= target) {
            ans = mid;
            hi = mid - 1;
        } else {
            lo = mid + 1;
        }
    }
    cout << "Lower bound index: " << ans << endl;
    return 0;
}`,
  },
  {
    id: 'monotonic_stack',
    titleKey: 'presets.monotonic_stack_title',
    descKey: 'presets.monotonic_stack_desc',
    stdin: '6\n4 2 6 3 8 5',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;
    // @viz array(h, pointers=[i], style="bars")
    vector<int> h(n);
    for (int i = 0; i < n; i++) {
        cin >> h[i];
    }

    vector<int> nge(n, -1);
    // @viz stl(st, container="stack")
    stack<int> st;

    for (int i = 0; i < n; i++) {
        while (!st.empty() && h[st.top()] < h[i]) {
            int idx = st.top();
            st.pop();
            nge[idx] = h[i];
        }
        st.push(i);
    }

    for (int i = 0; i < n; i++) {
        cout << nge[i] << " ";
    }
    cout << endl;
    return 0;
}`,
  },
  {
    id: 'stl_showcase',
    titleKey: 'presets.stl_showcase_title',
    descKey: 'presets.stl_showcase_desc',
    stdin: '6\n5 2 8 2 9 5',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> nums;
    priority_queue<int> pq;
    queue<int> q;
    map<int, int> freq;

    for (int i = 0; i < n; i++) {
        int x;
        cin >> x;
        nums.push_back(x);
        pq.push(x);
        q.push(x);
        freq[x] = freq[x] + 1;
    }

    int largest = pq.top();
    pq.pop();
    int firstIn = q.front();
    q.pop();

    cout << "Max=" << largest << " First=" << firstIn << endl;
    return 0;
}`,
  },
  {
    id: 'dijkstra_graph',
    titleKey: 'presets.dijkstra_graph_title',
    descKey: 'presets.dijkstra_graph_desc',
    stdin: '5 6\n0 1 2\n0 2 5\n1 2 1\n1 3 4\n2 4 3\n3 4 1',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n, m;
    cin >> n >> m;
    // @viz graph(adj, dist=dist, visited=vis, directed=true)
    vector<vector<pair<int, int>>> adj(n);
    for (int i = 0; i < m; i++) {
        int u, v, w;
        cin >> u >> v >> w;
        adj[u].push_back({v, w});
    }

    vector<int> dist(n, 1000000000);
    vector<int> vis(n, 0);
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<pair<int, int>>> pq;

    dist[0] = 0;
    pq.push({0, 0});

    while (!pq.empty()) {
        auto [d, u] = pq.top();
        pq.pop();
        if (vis[u]) continue;
        vis[u] = 1;
        for (auto [v, w] : adj[u]) {
            if (dist[u] + w < dist[v]) {
                dist[v] = dist[u] + w;
                pq.push({dist[v], v});
            }
        }
    }

    cout << "dist[4]=" << dist[4] << endl;
    return 0;
}`,
  },
  {
    id: 'kruskal_ufds',
    titleKey: 'presets.kruskal_ufds_title',
    descKey: 'presets.kruskal_ufds_desc',
    stdin: '5 6\n0 1 4\n0 2 2\n1 2 1\n1 3 5\n2 4 3\n3 4 2',
    code: `#include <bits/stdc++.h>
using namespace std;

struct Edge {
    int u;
    int v;
    int w;
};

bool cmpEdge(const Edge& a, const Edge& b) {
    return a.w < b.w;
}

vector<int> parent;
vector<int> rk;

int find_root(int x) {
    if (parent[x] == x) return x;
    parent[x] = find_root(parent[x]);
    return parent[x];
}

int main() {
    int n, m;
    cin >> n >> m;
    // @viz graph(edges, format="edges", n=n, mst=mst)
    vector<Edge> edges;
    for (int i = 0; i < m; i++) {
        int u, v, w;
        cin >> u >> v >> w;
        edges.push_back({u, v, w});
    }
    sort(edges.begin(), edges.end(), cmpEdge);

    // @viz ufds(parent, rank=rk)
    parent.resize(n);
    rk.assign(n, 0);
    for (int i = 0; i < n; i++) parent[i] = i;

    vector<int> mst;
    int total = 0;
    for (int i = 0; i < m; i++) {
        int ru = find_root(edges[i].u);
        int rv = find_root(edges[i].v);
        if (ru != rv) {
            if (rk[ru] < rk[rv]) swap(ru, rv);
            parent[rv] = ru;
            if (rk[ru] == rk[rv]) rk[ru]++;
            mst.push_back(i);
            total += edges[i].w;
        }
    }

    cout << "MST=" << total << endl;
    return 0;
}`,
  },
  {
    id: 'dp_knapsack',
    titleKey: 'presets.dp_knapsack_title',
    descKey: 'presets.dp_knapsack_desc',
    stdin: '',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n = 4, W = 6;
    vector<int> wt = {2, 3, 4, 2};
    vector<int> val = {3, 4, 5, 2};
    // @viz dp(dp, rows=wt, transition="knapsack")
    vector<vector<int>> dp(n + 1, vector<int>(W + 1, 0));

    for (int i = 1; i <= n; i++) {
        for (int w = 0; w <= W; w++) {
            dp[i][w] = dp[i - 1][w];
            if (w >= wt[i - 1]) {
                dp[i][w] = max(dp[i][w], dp[i - 1][w - wt[i - 1]] + val[i - 1]);
            }
        }
    }

    cout << "Best=" << dp[n][W] << endl;
    return 0;
}`,
  },
  {
    id: 'segtree_lazy',
    titleKey: 'presets.segtree_lazy_title',
    descKey: 'presets.segtree_lazy_desc',
    stdin: '',
    code: `#include <bits/stdc++.h>
using namespace std;

int n = 4;
vector<int> a = {1, 3, 5, 7};
// @viz segtree(tree, n=n, lazy=lazy)
vector<int> tree(16, 0);
vector<int> lazy(16, 0);

void build(int node, int l, int r) {
    if (l == r) {
        tree[node] = a[l];
        return;
    }
    int mid = (l + r) / 2;
    build(node * 2, l, mid);
    build(node * 2 + 1, mid + 1, r);
    tree[node] = tree[node * 2] + tree[node * 2 + 1];
}

void push_down(int node, int l, int r) {
    if (lazy[node] != 0 && l != r) {
        int mid = (l + r) / 2;
        lazy[node * 2] += lazy[node];
        lazy[node * 2 + 1] += lazy[node];
        tree[node * 2] += lazy[node] * (mid - l + 1);
        tree[node * 2 + 1] += lazy[node] * (r - mid);
        lazy[node] = 0;
    }
}

void update(int node, int l, int r, int ql, int qr, int v) {
    if (ql > r || qr < l) return;
    if (ql <= l && r <= qr) {
        tree[node] += v * (r - l + 1);
        lazy[node] += v;
        return;
    }
    push_down(node, l, r);
    int mid = (l + r) / 2;
    update(node * 2, l, mid, ql, qr, v);
    update(node * 2 + 1, mid + 1, r, ql, qr, v);
    tree[node] = tree[node * 2] + tree[node * 2 + 1];
}

int query(int node, int l, int r, int ql, int qr) {
    if (ql > r || qr < l) return 0;
    if (ql <= l && r <= qr) return tree[node];
    push_down(node, l, r);
    int mid = (l + r) / 2;
    return query(node * 2, l, mid, ql, qr) + query(node * 2 + 1, mid + 1, r, ql, qr);
}

int main() {
    build(1, 0, n - 1);
    update(1, 0, n - 1, 1, 2, 10);
    int ans = query(1, 0, n - 1, 1, 3);
    cout << "Sum[1..3]=" << ans << endl;
    return 0;
}`,
  },
  {
    id: 'fenwick_bit',
    titleKey: 'presets.fenwick_bit_title',
    descKey: 'presets.fenwick_bit_desc',
    stdin: '',
    code: `#include <bits/stdc++.h>
using namespace std;

int n = 6;
// @viz fenwick(bit, n=n)
vector<int> bit(7, 0);

void add(int idx, int val) {
    while (idx <= n) {
        bit[idx] += val;
        idx += idx & (-idx);
    }
}

int prefix_sum(int idx) {
    int s = 0;
    while (idx > 0) {
        s += bit[idx];
        idx -= idx & (-idx);
    }
    return s;
}

int main() {
    vector<int> vals = {2, 1, 4, 3, 5, 2};
    for (int i = 0; i < n; i++) {
        add(i + 1, vals[i]);
    }
    int ans = prefix_sum(5);
    cout << "Pref[1..5]=" << ans << endl;
    return 0;
}`,
  },
  {
    id: 'bitmask_subsets',
    titleKey: 'presets.bitmask_subsets_title',
    descKey: 'presets.bitmask_subsets_desc',
    stdin: '',
    code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    // @viz bitmask(mask, width=4, items=items)
    vector<int> items = {3, 5, 7, 11};
    int n = 4;
    int best_sum = 0;
    for (int mask = 0; mask < (1 << n); ++mask) {
        int cur = 0;
        for (int b = 0; b < n; ++b) {
            if (mask & (1 << b)) {
                cur += items[b];
            }
        }
        if (cur <= 18 && cur > best_sum) {
            best_sum = cur;
        }
    }
    cout << "Best=" << best_sum << endl;
    return 0;
}`,
  },
  {
    id: 'interactive_guess',
    titleKey: 'presets.interactive_guess_title',
    descKey: 'presets.interactive_guess_desc',
    stdin: '',
    code: `#include <iostream>
using namespace std;

int main() {
    // @viz interactive(judge, secret=37, max_queries=10)
    int lo = 1, hi = 64;
    int ans = -1;
    while (lo <= hi) {
        int mid = (lo + hi) / 2;
        cout << "? " << mid << endl;
        char resp;
        cin >> resp;
        if (resp == '=') {
            ans = mid;
            break;
        } else if (resp == '>') {
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    cout << "! " << ans << endl;
    return 0;
}`,
  },
  {
    id: 'sieve_primes',
    titleKey: 'presets.sieve_primes_title',
    descKey: 'presets.sieve_primes_desc',
    stdin: '',
    code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    // @viz sieve(is_prime)
    int n = 20;
    vector<int> is_prime(n + 1, 1);
    is_prime[0] = 0;
    is_prime[1] = 0;
    for (int p = 2; p * p <= n; ++p) {
        if (is_prime[p]) {
            for (int m = p * p; m <= n; m += p) {
                is_prime[m] = 0;
            }
        }
    }
    int cnt = 0;
    for (int i = 2; i <= n; ++i) {
        if (is_prime[i]) cnt++;
    }
    cout << "Primes=" << cnt << endl;
    return 0;
}`,
  },
  {
    id: 'grid_bfs',
    titleKey: 'presets.grid_bfs_title',
    descKey: 'presets.grid_bfs_desc',
    stdin: '',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    // @viz grid(maze, dist=dist)
    vector<string> maze = {
        "S.#..",
        "..#..",
        ".#..#",
        "....E"
    };
    int R = 4, C = 5;
    vector<vector<int>> dist(R, vector<int>(C, -1));
    queue<pair<int, int>> q;
    dist[0][0] = 0;
    q.push({0, 0});
    vector<int> dr = {-1, 1, 0, 0};
    vector<int> dc = {0, 0, -1, 1};
    while (!q.empty()) {
        auto cur = q.front();
        q.pop();
        int r = cur.first, c = cur.second;
        for (int k = 0; k < 4; ++k) {
            int nr = r + dr[k], nc = c + dc[k];
            if (nr < 0 || nr >= R || nc < 0 || nc >= C) continue;
            if (maze[nr][nc] == '#' || dist[nr][nc] != -1) continue;
            dist[nr][nc] = dist[r][c] + 1;
            q.push({nr, nc});
        }
    }
    cout << "Dist=" << dist[3][4] << endl;
    return 0;
}`,
  },
  {
    id: 'binary_tree',
    titleKey: 'presets.binary_tree_title',
    descKey: 'presets.binary_tree_desc',
    stdin: '',
    code: `#include <bits/stdc++.h>
using namespace std;

struct Node {
    int val;
    int left;
    int right;
};

// @viz tree(nodes, root=0)
vector<Node> nodes = {
    {10, 1, 2},
    {5, 3, 4},
    {15, -1, 5},
    {2, -1, -1},
    {7, -1, -1},
    {20, -1, -1}
};
vector<int> order;

void inorder(int u) {
    if (u == -1) return;
    inorder(nodes[u].left);
    order.push_back(nodes[u].val);
    inorder(nodes[u].right);
}

int main() {
    inorder(0);
    for (int i = 0; i < (int)order.size(); ++i) {
        if (i) cout << " ";
        cout << order[i];
    }
    cout << endl;
    return 0;
}`,
  },
  {
    id: 'trie_words',
    titleKey: 'presets.trie_words_title',
    descKey: 'presets.trie_words_desc',
    stdin: '',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    // @viz trie(trie, end=is_end)
    vector<vector<int>> trie(1, vector<int>(26, 0));
    vector<int> is_end(1, 0);
    vector<string> words = {"cat", "car", "dog"};
    for (int wi = 0; wi < (int)words.size(); ++wi) {
        string w = words[wi];
        int cur = 0;
        for (int i = 0; i < (int)w.size(); ++i) {
            int c = w[i] - 'a';
            if (trie[cur][c] == 0) {
                trie[cur][c] = (int)trie.size();
                trie.push_back(vector<int>(26, 0));
                is_end.push_back(0);
            }
            cur = trie[cur][c];
        }
        is_end[cur] = 1;
    }
    cout << "Nodes=" << trie.size() << endl;
    return 0;
}`,
  },
];
