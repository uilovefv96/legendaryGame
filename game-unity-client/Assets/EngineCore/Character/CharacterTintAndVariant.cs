using UnityEngine;

namespace EngineCore
{
    public sealed class CharacterTintAndVariant : MonoBehaviour
    {
        readonly MaterialPropertyBlock properties=new();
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
            foreach(var skin in GetComponentsInChildren<SkinnedMeshRenderer>())
            {
                skin.GetPropertyBlock(properties);
                properties.SetColor("_Robe",robe);
                properties.SetColor("_Edge",edge);
                properties.SetColor("_Motif",motif);
                skin.SetPropertyBlock(properties);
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
