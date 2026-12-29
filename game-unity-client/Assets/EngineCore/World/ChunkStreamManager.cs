using System;
using System.Collections.Generic;
using System.Diagnostics;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace EngineCore.World
{
    public sealed class ChunkStreamManager : MonoBehaviour
    {
        enum State { Unloaded, Loading, Loaded }
        sealed class Entry
        {
            public string code;
            public int col, row;
            public Vector3 center;
            public Func<Action<GameObject>, Action> begin;
            public Action cancel, release;
            public GameObject root;
            public State state;
            public int generation;
            public float distance, retry;
        }

        readonly List<Entry> chunks = new(16);
        readonly List<Entry> pending = new(16);
        readonly Stopwatch switchWatch = new();
        static readonly Comparison<Entry> ByDistance = (a, b) => a.distance.CompareTo(b.distance);

        public Transform player;
        public float loadRadius = 42, unloadRadius = 50;
        public int maxLoadsPerFrame = 1;
        public bool overview;
        public bool quietLogs;

        // 通用规则网格窗口模式（例如 4×4 块、每块 250 m、九宫格 halfWindow=1）
        bool gridMode;
        int gridCols, gridRows, gridHalfWindow;
        float gridChunkSize;
        Vector2 gridOrigin;
        Entry[,] gridLookup;

        public int Active { get; private set; }
        public int Loads { get; private set; }
        public int Unloads { get; private set; }
        public int PeakActive { get; private set; }
        public int TotalChunks => chunks.Count;
        public Vector2Int CurrentCell { get; private set; }
        public string CurrentChunkCode { get; private set; } = "--";
        public float LastSwitchMs { get; private set; }

        public void ConfigureGrid(int cols, int rows, float chunkSize, Vector2 origin, int halfWindow = 1)
        {
            if (cols <= 0 || rows <= 0 || chunkSize <= 0)
                throw new ArgumentOutOfRangeException(nameof(chunkSize), "网格分块参数必须为正值");
            gridMode = true;
            gridCols = cols;
            gridRows = rows;
            gridChunkSize = chunkSize;
            gridOrigin = origin;
            gridHalfWindow = Mathf.Max(0, halfWindow);
            gridLookup = new Entry[cols, rows];
            foreach (var e in chunks)
                if (e.col >= 0 && e.col < cols && e.row >= 0 && e.row < rows)
                    gridLookup[e.col, e.row] = e;
        }

        public void RegisterAsync(string code, Vector3 center, Func<Action<GameObject>, Action> beginLoad, Action onUnload) =>
            RegisterGridAsync(code, -1, -1, center, beginLoad, onUnload);

        public void RegisterGridAsync(string code, int col, int row, Vector3 center, Func<Action<GameObject>, Action> beginLoad, Action onUnload)
        {
            var e = new Entry { code = code, col = col, row = row, center = center, begin = beginLoad, release = onUnload };
            chunks.Add(e);
            if (gridMode && gridLookup != null && col >= 0 && col < gridCols && row >= 0 && row < gridRows)
                gridLookup[col, row] = e;
        }

        public bool IsLoaded(int col, int row)
        {
            if (gridLookup == null || col < 0 || col >= gridCols || row < 0 || row >= gridRows) return false;
            var e = gridLookup[col, row];
            return e != null && e.state == State.Loaded;
        }

        public void UnloadAll()
        {
            for (int i = 0; i < chunks.Count; i++) Drop(chunks[i]);
        }

        void Drop(Entry e)
        {
            e.generation++;
            if (e.state == State.Loading) e.cancel?.Invoke();
            if (e.state == State.Loaded)
            {
                if (e.root) e.root.SetActive(false);
                Destroy(e.root);
                e.release?.Invoke();
                Active--;
                Unloads++;
            }
            e.cancel = null;
            e.root = null;
            e.state = State.Unloaded;
        }

        int lastFrame = -1, created;
        // 多个网络请求可能同时完成，实例化也要按帧限流。
        public bool CanInstantiate()
        {
            if (overview) return true;
            if (lastFrame != Time.frameCount) { lastFrame = Time.frameCount; created = 0; }
            if (created >= maxLoadsPerFrame) return false;
            created++;
            return true;
        }

        // 碰撞与地形常驻。取消时先作废旧回调，快速折返不会接收上次请求的实例。
        public void Refresh()
        {
            if (!player || chunks.Count == 0) return;

            var pos = player.position;
            int curCol = 0, curRow = 0;
            if (gridMode)
            {
                curCol = Mathf.Clamp(Mathf.FloorToInt((pos.x - gridOrigin.x) / gridChunkSize), 0, gridCols - 1);
                curRow = Mathf.Clamp(Mathf.FloorToInt((pos.z - gridOrigin.y) / gridChunkSize), 0, gridRows - 1);
                CurrentCell = new Vector2Int(curCol, curRow);
                var current = gridLookup[curCol, curRow];
                if (current != null) CurrentChunkCode = current.code;
            }

            pending.Clear();
            bool mutated = false;
            switchWatch.Restart();

            float loadSq = loadRadius * loadRadius;
            float unloadSq = unloadRadius * unloadRadius;
            float now = Time.unscaledTime;
            float nearestSq = float.MaxValue;
            Entry nearestEntry = null;

            for (int i = 0; i < chunks.Count; i++)
            {
                var e = chunks[i];
                var d = pos - e.center;
                e.distance = d.x * d.x + d.z * d.z;
                if (!gridMode && e.distance < nearestSq)
                {
                    nearestSq = e.distance;
                    nearestEntry = e;
                }

                bool shouldKeep, shouldLoad;
                if (overview)
                {
                    shouldKeep = true;
                    shouldLoad = true;
                }
                else if (gridMode)
                {
                    bool inWindow = Mathf.Abs(e.col - curCol) <= gridHalfWindow && Mathf.Abs(e.row - curRow) <= gridHalfWindow;
                    shouldKeep = inWindow;
                    shouldLoad = inWindow;
                }
                else
                {
                    shouldKeep = e.distance <= unloadSq;
                    shouldLoad = e.distance <= loadSq;
                }

                if (!shouldKeep && e.state != State.Unloaded)
                {
                    Drop(e);
                    mutated = true;
                }
                if (shouldLoad && e.state == State.Unloaded && now >= e.retry)
                    pending.Add(e);
            }

            if (!gridMode && nearestEntry != null) CurrentChunkCode = nearestEntry.code;

            if (pending.Count > 1) pending.Sort(ByDistance);
            int budget = overview ? pending.Count : maxLoadsPerFrame;
            for (int i = 0; i < pending.Count && budget > 0; i++, budget--)
            {
                var e = pending[i];
                e.state = State.Loading;
                int token = ++e.generation;
                mutated = true;
                e.cancel = e.begin(root => OnLoaded(e, token, root));
            }

            switchWatch.Stop();
            if (mutated) LastSwitchMs = (float)switchWatch.Elapsed.TotalMilliseconds;
        }

        void OnLoaded(Entry e, int token, GameObject root)
        {
            if (token != e.generation)
            {
                if (root) Destroy(root);
                return;
            }
            if (!root)
            {
                e.state = State.Unloaded;
                e.retry = Time.unscaledTime + 3;
                Debug.LogWarning("区块加载失败，稍后重试：" + e.code);
                return;
            }
            e.root = root;
            e.state = State.Loaded;
            Active++;
            Loads++;
            if (Active > PeakActive) PeakActive = Active;
            if (!quietLogs) Debug.Log($"CHUNK {e.code} active={Active} unloads={Unloads}");
        }

        void LateUpdate() => Refresh();
        void OnDestroy() => UnloadAll();
    }
}
