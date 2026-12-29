using UnityEngine;

namespace EngineCore
{
    public sealed class CharacterTintAndVariant : MonoBehaviour
    {
        // 每个染色实例独立写入材质常量，避免属性块让角色退出 SRP Batcher。
        Material[] variants;
        void OnDestroy()
        {
            if(variants!=null) foreach(var variant in variants) Destroy(variant);
        }
        Transform[] sockets;
        Vector3 original;
        void Awake()
        {
            sockets=GetComponentsInChildren<Transform>(true);
            original=transform.localScale;
        }
        public void Apply(Color robe,Color edge,Color motif,float height)
        {
            transform.localScale=Vector3.Scale(original,new Vector3(1,Mathf.Clamp(height,.94f,1.06f),1));
            if(variants==null)
            {
                var skins=GetComponentsInChildren<SkinnedMeshRenderer>();
                variants=new Material[skins.Length];
                for(int i=0;i<skins.Length;i++)
                    skins[i].sharedMaterial=variants[i]=new Material(skins[i].sharedMaterial);
            }
            foreach(var properties in variants)
            {
                properties.SetColor("_Robe",robe);
                properties.SetColor("_Edge",edge);
                properties.SetColor("_Motif",motif);
            }
        }
        public void Attach(Transform item,string socket,Vector3 offset,Quaternion rotation,float scale=1)
        {
            foreach(var bone in sockets) if(bone.name==socket)
            {
                item.SetParent(bone,false);
                float unit=1/Mathf.Abs(bone.lossyScale.x);
                item.SetLocalPositionAndRotation(offset*unit,rotation);
                item.localScale=Vector3.one*(unit*scale);
                return;
            }
            Debug.LogError("挂点缺失："+socket);
        }
    }
}
