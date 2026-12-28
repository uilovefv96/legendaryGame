using UnityEngine;

namespace EngineCore
{
    public interface IChunkLoader
    {
        WorldChunk Load(Vector2Int index);
        void Unload(Vector2Int index);
    }

    public sealed class WorldChunk : MonoBehaviour
    {
        public Texture2D heightMap;
        public Vector2 heightRange;
        public LayerMask blockers, occluders;

        // 线性灰度高度只用于渲染遮挡，不能代替服务端通行判定。
        public float Height(Vector2 uv) => Mathf.Lerp(heightRange.x, heightRange.y,
            heightMap.GetPixelBilinear(uv.x, uv.y).r);
        public bool Blocked(Vector3 point, float radius) => Physics.CheckSphere(point, radius, blockers);
        public bool Occluded(Vector3 eye, Vector3 point) => Physics.Linecast(eye, point, occluders);
    }
}
