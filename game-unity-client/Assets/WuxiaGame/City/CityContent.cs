using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;

namespace WuxiaGame.City
{
    // 启动资源与人物随场景常驻；共享网格由各区单独租用。
    sealed class CityContent
    {
        readonly Dictionary<string,AsyncOperationHandle> handles=new();
        public T Get<T>(string key) where T:Object => (T)handles[key].Result;
        public void Request<T>(string key) where T:Object
        {
            if(handles.TryGetValue(key,out var previous))
            {
                if(previous.Status!=AsyncOperationStatus.Failed) return;
                Addressables.Release(previous);
            }
            handles[key]=Addressables.LoadAssetAsync<T>(key);
        }
        public IEnumerator Actor(string id)
        {
            Request<GameObject>("combat/actor/"+id);
            var op=handles["combat/actor/"+id];
            if(!op.IsDone) yield return op;
        }
        public IEnumerator Bootstrap()
        {
            yield return Addressables.InitializeAsync();
            Request<TextAsset>("city/meta"); Request<TextAsset>("city/world");
            Request<TextAsset>("combat/moves"); Request<RuntimeAnimatorController>("combat/controller");
            Request<Texture2D>("city/tex/roads");
            for(int i=0;i<9;i++) foreach(string channel in new[]{"diffuse","normal","roughness"})
                Request<Texture2D>("city/tex/"+channel+i);
            foreach(var op in handles.Values) if(!op.IsDone) yield return op;
        }
        public IEnumerator WaitAll()
        {
            foreach(var op in handles.Values) if(!op.IsDone) yield return op;
        }
        public void Dispose()
        {
            foreach(var op in handles.Values) if(op.IsValid()) Addressables.Release(op);
            handles.Clear();
        }
    }
}
