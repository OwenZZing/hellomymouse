const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const FRESH_MS = 45_000;

export type PublicPost = {
  id?: string;
  name: string;
  comment: string;
  editable?: boolean;
  created?: number;
  updated?: number;
};

type Snapshot = { posts: PublicPost[]; status: "loading" | "ready" | "failed" };

// Share only public rows within this tab. Never persist form input or credentials.
export function createPostStore(board: "guestbook" | "reviews") {
  const initial: Snapshot = { posts: [], status: "loading" };
  let snapshot = initial;
  let freshUntil = 0;
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  function publish(next: Snapshot) {
    snapshot = next;
    listeners.forEach(listener => listener());
  }

  async function read(): Promise<PublicPost[]> {
    const res = await fetch(`${API_URL}/api/${board}`, {
      cache: "no-store",
      signal: AbortSignal.timeout?.(20_000),
    });
    if (!res.ok) throw new Error("Could not load posts");
    const data = await res.json();
    const rows = board === "reviews" ? data.reviews : data.entries;
    if (!Array.isArray(rows)) throw new Error("Invalid post list");
    return rows;
  }

  function load(force = false): Promise<void> {
    if (pending) return pending;
    if (!force && snapshot.status === "ready" && Date.now() < freshUntil) return Promise.resolve();
    const request = read().then(posts => {
      if (pending !== request) return;
      pending = undefined;
      freshUntil = Date.now() + FRESH_MS;
      publish({ posts, status: "ready" });
    }, () => {
      if (pending !== request) return;
      pending = undefined;
      publish({ ...snapshot, status: "failed" });
    });
    pending = request;
    return request;
  }

  function apply(id: string, saved?: PublicPost) {
    // A GET started before the successful write must not undo it.
    pending = undefined;
    const { posts, status } = snapshot;
    const next = posts.slice();
    const index = posts.findIndex(post => post.id === id);
    if (saved) next[index < 0 ? next.length : index] = saved;
    else if (index >= 0) next.splice(index, 1);
    publish({ posts: next, status });
    if (status !== "ready") void load(true);
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
    refresh: () => load(true),
    apply,
  };
}
