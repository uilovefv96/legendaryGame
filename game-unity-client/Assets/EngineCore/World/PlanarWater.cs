using UnityEngine;

namespace EngineCore.World
{
    [DefaultExecutionOrder(220)]
    public sealed class PlanarWater : MonoBehaviour
    {
        public Camera source;
        public Material water;
        public float height;
        Camera mirror;
        RenderTexture target;

        void Start()
        {
            if (Application.platform==RuntimePlatform.WebGLPlayer) return;
            mirror=new GameObject("Canal reflection").AddComponent<Camera>();
            mirror.CopyFrom(source);
            mirror.depth=source.depth-1;
            mirror.cullingMask=~((1<<4)|(1<<27));
            target=new RenderTexture(512,512,24,RenderTextureFormat.DefaultHDR);
            mirror.targetTexture=target;
            water.SetTexture("_Reflection",target);
            water.SetFloat("_HasMirror",1);
        }

        void LateUpdate()
        {
            if (!mirror) return;
            // 倒置相机的上向量在屏幕 Y 上取反；仅反射岸上几何，不渲染水面自身。
            var t=source.transform;
            var p=t.position;
            p.y=2*height-p.y;
            mirror.transform.SetPositionAndRotation(p,Quaternion.LookRotation(Vector3.Reflect(t.forward,Vector3.up),
                -Vector3.Reflect(t.up,Vector3.up)));
            mirror.aspect=source.aspect;
            mirror.orthographic=source.orthographic;
            mirror.fieldOfView=source.fieldOfView;
            mirror.orthographicSize=source.orthographicSize;
            var normal=mirror.worldToCameraMatrix.MultiplyVector(Vector3.up);
            var point=mirror.worldToCameraMatrix.MultiplyPoint(Vector3.up*(height+.02f));
            mirror.ResetProjectionMatrix();
            mirror.projectionMatrix=mirror.CalculateObliqueMatrix(new Vector4(normal.x,normal.y,normal.z,-Vector3.Dot(point,normal)));
        }

        void OnDestroy()
        {
            if (mirror) Destroy(mirror.gameObject);
            if (target) { target.Release(); Destroy(target); }
        }
    }
}
