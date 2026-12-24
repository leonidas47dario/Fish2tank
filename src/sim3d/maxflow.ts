/**
 * Minimum cut on a pixel grid (Dinic's max-flow) - spec 069.
 *
 * The step that makes the cut-out follow the fish's real outline: each pixel
 * pays to be called fish or background (from the colour models), neighbours
 * pay to disagree unless there is a colour edge between them, and the
 * cheapest labelling is a minimum s-t cut.
 *
 * PURE and allocation-light (typed arrays throughout). A 160x120 grid with
 * 8-neighbour links solves in tens of milliseconds.
 */

export class FlowGraph {
  readonly n: number;
  private head: Int32Array;
  private next: Int32Array;
  private to: Int32Array;
  private cap: Float64Array;
  private edges = 0;

  constructor(nodes: number, maxEdges: number) {
    this.n = nodes;
    this.head = new Int32Array(nodes).fill(-1);
    this.next = new Int32Array(maxEdges * 2);
    this.to = new Int32Array(maxEdges * 2);
    this.cap = new Float64Array(maxEdges * 2);
  }

  /** Edge a->b with capacity `ab`, and b->a with capacity `ba`. */
  add(a: number, b: number, ab: number, ba = 0): void {
    const e = this.edges;
    this.to[e] = b; this.cap[e] = ab; this.next[e] = this.head[a]!; this.head[a] = e;
    this.to[e + 1] = a; this.cap[e + 1] = ba; this.next[e + 1] = this.head[b]!; this.head[b] = e + 1;
    this.edges += 2;
  }

  /** Runs max-flow; returns 1 for every node left on the source side. */
  minCut(s: number, t: number): Uint8Array {
    const level = new Int32Array(this.n);
    const it = new Int32Array(this.n);
    const queue = new Int32Array(this.n);
    const stack = new Int32Array(this.n);
    const via = new Int32Array(this.n);

    const bfs = (): boolean => {
      level.fill(-1);
      let qh = 0, qt = 0;
      queue[qt++] = s; level[s] = 0;
      while (qh < qt) {
        const u = queue[qh++]!;
        for (let e = this.head[u]!; e >= 0; e = this.next[e]!) {
          const w = this.to[e]!;
          if (level[w]! < 0 && this.cap[e]! > 1e-12) { level[w] = level[u]! + 1; queue[qt++] = w; }
        }
      }
      return level[t]! >= 0;
    };

    // Iterative DFS for one augmenting path at a time along the level graph.
    const augment = (): number => {
      let top = 0;
      stack[top++] = s;
      while (top > 0) {
        const u = stack[top - 1]!;
        if (u === t) {
          let f = Infinity;
          for (let k = 1; k < top; k++) f = Math.min(f, this.cap[via[k]!]!);
          for (let k = 1; k < top; k++) { this.cap[via[k]!]! -= f; this.cap[via[k]! ^ 1]! += f; }
          return f;
        }
        let advanced = false;
        for (; it[u]! >= 0; it[u] = this.next[it[u]!]!) {
          const e = it[u]!;
          const w = this.to[e]!;
          if (this.cap[e]! > 1e-12 && level[w] === level[u]! + 1) {
            via[top] = e; stack[top++] = w; advanced = true;
            break;
          }
        }
        if (!advanced) {
          level[u] = -1; // dead end: prune
          top--;
          if (top > 0) { const p = stack[top - 1]!; it[p] = this.next[it[p]!]!; }
        }
      }
      return 0;
    };

    while (bfs()) {
      it.set(this.head);
      while (augment() > 0) { /* keep pushing until the level graph is blocked */ }
    }

    // Source side = reachable from s in the residual graph.
    const side = new Uint8Array(this.n);
    let qh = 0, qt = 0;
    queue[qt++] = s; side[s] = 1;
    while (qh < qt) {
      const u = queue[qh++]!;
      for (let e = this.head[u]!; e >= 0; e = this.next[e]!) {
        const w = this.to[e]!;
        if (!side[w] && this.cap[e]! > 1e-12) { side[w] = 1; queue[qt++] = w; }
      }
    }
    return side;
  }
}
