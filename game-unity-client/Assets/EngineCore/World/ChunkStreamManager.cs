using System;
using System.Collections.Generic;
using UnityEngine;

namespace EngineCore.World
{
    public sealed class ChunkStreamManager : MonoBehaviour
    {
        sealed class Entry
        {
            public Vector3 center;
            public Func<GameObject> load;
            public GameObject root;
        }
        readonly List<Entry> chunks = new();
        public Transform player;
        public float loadRadius = 42, unloadRadius = 50;
        public bool overview;
        public int Active { get; private set; }
        public int Loads { get; private set; }
        public int Unloads { get; private set; }

        public void Register(Vector3 center, Func<GameObject> factory) =>
            chunks.Add(new Entry { center = center, load = factory });

        // 两圈滞回防止跨边界反复创建。碰撞与地形常驻，卸载只释放该区实例。
        public void Refresh()
        {
            Active = 0;
            foreach (var chunk in chunks)
            {
                float distance = Vector3.Distance(player.position, chunk.center);
                if (!chunk.root && (overview || distance <= loadRadius))
                {
                    chunk.root = chunk.load();
                    Loads++;
                }
                if (chunk.root && !overview && distance > unloadRadius)
                {
                    chunk.root.SetActive(false);
                    Destroy(chunk.root);
                    chunk.root = null;
                    Unloads++;
                }
                if (chunk.root) Active++;
            }
        }
        void LateUpdate() => Refresh();
    }
}
