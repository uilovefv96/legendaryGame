using System;
using System.Collections.Generic;
using UnityEngine;

namespace EngineCore.World
{
    public sealed class ChunkStreamManager : MonoBehaviour
    {
        enum State { Unloaded, Loading, Loaded }
        sealed class Entry
        {
            public string code;
            public Vector3 center;
            public Func<Action<GameObject>,Action> begin;
            public Action cancel,release;
            public GameObject root;
            public State state;
            public int generation;
            public float distance,retry;
        }
        readonly List<Entry> chunks=new();
        readonly List<Entry> pending=new();
        public Transform player;
        public float loadRadius=42,unloadRadius=50;
        public int maxLoadsPerFrame=1;
        public bool overview;
        public int Active { get; private set; }
        public int Loads { get; private set; }
        public int Unloads { get; private set; }

        public void RegisterAsync(string code,Vector3 center,Func<Action<GameObject>,Action> beginLoad,Action onUnload) =>
            chunks.Add(new Entry { code=code,center=center,begin=beginLoad,release=onUnload });

        void Drop(Entry e)
        {
            e.generation++;
            if(e.state==State.Loading) e.cancel?.Invoke();
            if(e.state==State.Loaded)
            {
                if(e.root) e.root.SetActive(false);
                Destroy(e.root);
                e.release();
                Active--; Unloads++;
            }
            e.cancel=null; e.root=null; e.state=State.Unloaded;
        }

        int lastFrame=-1,created;
        // 多个网络请求可能同时完成，实例化也要按帧限流。
        public bool CanInstantiate()
        {
            if(overview) return true;
            if(lastFrame!=Time.frameCount) { lastFrame=Time.frameCount; created=0; }
            if(created>=maxLoadsPerFrame) return false;
            created++;
            return true;
        }

        // 碰撞与地形常驻。取消时先作废旧回调，快速折返不会接收上次请求的实例。
        public void Refresh()
        {
            pending.Clear();
            foreach(var e in chunks)
            {
                e.distance=(player.position-e.center).sqrMagnitude;
                if(!overview && e.distance>unloadRadius*unloadRadius && e.state!=State.Unloaded) Drop(e);
                if(e.state==State.Unloaded && Time.unscaledTime>=e.retry && (overview||e.distance<=loadRadius*loadRadius)) pending.Add(e);
            }
            pending.Sort((a,b)=>a.distance.CompareTo(b.distance));
            int budget=overview?pending.Count:maxLoadsPerFrame;
            foreach(var e in pending)
            {
                if(budget--<=0) break;
                e.state=State.Loading;
                int token=++e.generation;
                e.cancel=e.begin(root=>{
                    if(token!=e.generation) { if(root) Destroy(root); return; }
                    if(!root)
                    {
                        e.state=State.Unloaded; e.retry=Time.unscaledTime+3;
                        Debug.LogWarning("区块加载失败，稍后重试："+e.code);
                        return;
                    }
                    e.root=root; e.state=State.Loaded;
                    Active++; Loads++;
                    Debug.Log($"CHUNK {e.code} active={Active} unloads={Unloads}");
                });
            }
        }
        void LateUpdate() => Refresh();
        void OnDestroy() { foreach(var e in chunks) Drop(e); }
    }
}
