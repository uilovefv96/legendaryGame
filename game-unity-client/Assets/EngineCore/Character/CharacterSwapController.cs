using System;
using System.Linq;
using UnityEngine;

namespace EngineCore
{
    public sealed class CharacterSwapController : MonoBehaviour
    {
        public Animator Rig { get; private set; }
        public Transform Grip { get; private set; }
        public int Index { get; private set; }=-1;
        public RuntimeAnimatorController controller;
        public Func<int,GameObject> prefab;
        public Shader surface;
        public void Select(int index,string socket)
        {
            if(Index==index) return;
            var instance=Instantiate(prefab(index),transform,false);
            var next=instance.GetComponent<Animator>();
            next.runtimeAnimatorController=controller;
            next.applyRootMotion=false;
            next.cullingMode=AnimatorCullingMode.AlwaysAnimate;
            var bones=instance.GetComponentsInChildren<Transform>();
            Grip=bones.Single(t=>t.name==socket);
            var skin=instance.GetComponentInChildren<SkinnedMeshRenderer>();
            if(surface) skin.material.shader=surface;
            instance.AddComponent<SpringBoneChain>().Bind(bones,skin);
            if(Rig)
            {
                Rig.gameObject.SetActive(false);
                Destroy(Rig.gameObject);
            }
            Rig=next;
            Index=index;
        }
    }
}
