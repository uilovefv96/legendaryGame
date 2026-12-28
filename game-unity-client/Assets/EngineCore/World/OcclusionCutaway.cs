using UnityEngine;

namespace EngineCore.World
{
    [DefaultExecutionOrder(200)]
    public sealed class OcclusionCutaway : MonoBehaviour
    {
        public Transform player;
        public Camera view;
        public bool bypass;
        public float Fade { get; private set; }
        public const int Roof=28, Foliage=29;

        void LateUpdate()
        {
            Vector3 pivot=player.position+Vector3.up*.9f;
            int mask=(1<<Roof)|(1<<Foliage);
            // 起点位于檐下体积内时 SphereCast 不返回命中，因此额外检查重叠。
            bool hit=!bypass && (Physics.CheckSphere(pivot,.65f,mask,QueryTriggerInteraction.Collide) ||
                Physics.SphereCast(pivot,.65f,-view.transform.forward,out _,40,mask,QueryTriggerInteraction.Collide));
            Fade=Mathf.MoveTowards(Fade,hit?1:0,Time.deltaTime/.18f);
            Shader.SetGlobalVector("_PlayerFocus",new Vector4(pivot.x,pivot.y,pivot.z,Fade));
        }
    }
}
