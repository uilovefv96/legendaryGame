using System.Linq;
using UnityEngine;

namespace EngineCore
{
    public sealed class SpringBoneChain : MonoBehaviour
    {
        Transform[] chain;
        Quaternion[] rest;
        SkinnedMeshRenderer face;
        int left,right,brow;
        Vector3 previous,velocity;
        Vector2 angle,rate;
        public float effort;

        public void Bind(Transform[] bones,SkinnedMeshRenderer skin)
        {
            chain=bones.Where(t=>t.name.StartsWith("Hair_Back_")||t.name.StartsWith("Cloth_")).ToArray();
            rest=chain.Select(t=>t.localRotation).ToArray();
            face=skin;
            left=skin.sharedMesh.GetBlendShapeIndex("Blink_L");
            right=skin.sharedMesh.GetBlendShapeIndex("Blink_R");
            brow=skin.sharedMesh.GetBlendShapeIndex("Brow_Frown");
            previous=transform.position;
            Debug.Log($"RIG {name} springs={chain.Length} face={left}/{right}/{brow}");
        }

        void OnDestroy()
        {
            if(face) Destroy(face.sharedMaterial);
        }

        void LateUpdate()
        {
            float dt=Mathf.Min(Time.deltaTime,.04f);
            if(dt<=0) return;
            var v=Vector3.ClampMagnitude(transform.InverseTransformDirection(transform.position-previous)/dt,6);
            previous=transform.position;
            // 以绑定姿态为基准，每帧重建，限幅吸收传送和低帧率冲击。
            var target=new Vector2(v.z+v.y*.75f+effort*2,-v.x+effort*1.8f);
            rate+=(target-angle)*dt*115+(new Vector2(velocity.y-v.y,velocity.x-v.x))*1.8f;
            rate*=Mathf.Exp(-11*dt);
            velocity=v;
            angle=Vector2.ClampMagnitude(angle+rate*dt,7);
            for(int i=0;i<chain.Length;i++)
            {
                var bone=chain[i];
                float scale=bone.name.StartsWith("Hair")?1:.55f;
                bone.localRotation=rest[i]*Quaternion.Euler(angle.x*scale,0,angle.y*scale);
            }
            float blink=100*Mathf.Clamp01(1-Mathf.Abs(Time.time%3.73f-2.7f)*13);
            if(left>=0) face.SetBlendShapeWeight(left,blink);
            if(right>=0) face.SetBlendShapeWeight(right,blink);
            if(brow>=0) face.SetBlendShapeWeight(brow,effort*68);
        }
    }
}
