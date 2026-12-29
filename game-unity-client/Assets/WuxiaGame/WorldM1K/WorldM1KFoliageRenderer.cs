using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// 零 GC GPU Instancing 透明叶卡植被渲染器（复用 Linchuan/FoliageCard 与既有 4 张叶卡图集）。
    /// 与 ChunkStreamManager 成对注册/注销每个分块的实例矩阵缓冲，稳态每帧严格 0 B GC、≤ 8 DrawCall。
    /// </summary>
    public sealed class WorldM1KFoliageRenderer : MonoBehaviour
    {
        public const int TypeBamboo = 0;
        public const int TypeMaple = 1;
        public const int TypeWillow = 2;
        public const int TypeReed = 3;
        public const int TypeCount = 4;

        readonly Mesh[] meshes = new Mesh[TypeCount];
        readonly Material[] mats = new Material[TypeCount];
        readonly Dictionary<string, Matrix4x4[][]> chunkBuffers = new(16);
        // 避免 Dictionary 迭代装箱，维护纯列表供每帧零 GC 遍历
        readonly List<Matrix4x4[][]> activeLists = new(16);
        readonly List<string> activeKeys = new(16);

        readonly Matrix4x4[] nearBuf = new Matrix4x4[1023];
        readonly Matrix4x4[] farBuf = new Matrix4x4[1023];

        Camera lens;
        bool initialized;

        public int LiveChunkEntries => activeLists.Count;
        public int LastDrawCallCount { get; private set; }

        public void Initialize(Material bambooMat, Material mapleMat, Material willowMat, Material reedMat, Camera cam)
        {
            if (initialized) return;
            initialized = true;
            lens = cam;

            mats[TypeBamboo] = bambooMat;
            mats[TypeMaple] = mapleMat;
            mats[TypeWillow] = willowMat;
            mats[TypeReed] = reedMat;

            for (int t = 0; t < TypeCount; t++)
                meshes[t] = BuildTreeMesh(t);
        }

        public void RegisterChunk(string code, Matrix4x4[][] perTypeMatrices)
        {
            if (!initialized || perTypeMatrices == null) return;
            if (chunkBuffers.ContainsKey(code)) UnregisterChunk(code);
            chunkBuffers[code] = perTypeMatrices;
            activeKeys.Add(code);
            activeLists.Add(perTypeMatrices);
        }

        public void UnregisterChunk(string code)
        {
            if (!chunkBuffers.Remove(code)) return;
            for (int i = 0; i < activeKeys.Count; i++)
            {
                if (activeKeys[i] == code)
                {
                    int last = activeKeys.Count - 1;
                    activeKeys[i] = activeKeys[last];
                    activeLists[i] = activeLists[last];
                    activeKeys.RemoveAt(last);
                    activeLists.RemoveAt(last);
                    break;
                }
            }
        }

        public void ClearAll()
        {
            chunkBuffers.Clear();
            activeKeys.Clear();
            activeLists.Clear();
        }

        void Update()
        {
            if (!initialized) return;
            if (!lens) lens = Camera.main;
            if (!lens || activeLists.Count == 0) { LastDrawCallCount = 0; return; }

            Vector3 eye = lens.transform.position;
            Vector3 front = lens.transform.forward;
            int calls = 0;

            for (int t = 0; t < TypeCount; t++)
            {
                var mat = mats[t];
                var mesh = meshes[t];
                if (!mat || !mesh) continue;

                bool isReed = t == TypeReed;
                float maxDistSq = isReed ? 58f * 58f : 265f * 265f;
                float shadowDistSq = isReed ? 18f * 18f : 42f * 42f;
                int nearCount = 0;
                int farCount = 0;

                for (int c = 0; c < activeLists.Count; c++)
                {
                    var arr = activeLists[c][t];
                    if (arr == null) continue;
                    for (int i = 0; i < arr.Length; i++)
                    {
                        var m = arr[i];
                        float dx = m.m03 - eye.x;
                        float dy = m.m13 - eye.y;
                        float dz = m.m23 - eye.z;
                        float dSq = dx * dx + dy * dy + dz * dz;
                        if (dSq > maxDistSq) continue;

                        if (dSq <= shadowDistSq)
                        {
                            if (nearCount < 1023) nearBuf[nearCount++] = m;
                        }
                        else
                        {
                            float dot = dx * front.x + dy * front.y + dz * front.z;
                            if (dot > -12f && dot * dot >= dSq * 0.16f - 100f)
                            {
                                if (farCount < 1023) farBuf[farCount++] = m;
                            }
                        }
                    }
                }

                if (nearCount > 0)
                {
                    Graphics.DrawMeshInstanced(mesh, 0, mat, nearBuf, nearCount, null, ShadowCastingMode.On, true, 0, null, LightProbeUsage.Off);
                    calls++;
                }
                if (farCount > 0)
                {
                    Graphics.DrawMeshInstanced(mesh, 0, mat, farBuf, farCount, null, ShadowCastingMode.Off, true, 0, lens, LightProbeUsage.Off);
                    calls++;
                }
            }

            LastDrawCallCount = calls;
        }

        static Vector3 Rad(float a) => new(Cos(a), 0f, Sin(a));

        static Mesh BuildTreeMesh(int type)
        {
            var rng = new System.Random(2912 + type * 131);
            float Rand(float lo, float hi) => Lerp(lo, hi, (float)rng.NextDouble());

            var v = new List<Vector3>(512);
            var uv = new List<Vector2>(512);
            var normals = new List<Vector3>(512);
            var colors = new List<Color>(512);
            var ids = new List<int>(1024);

            bool bamboo = type == TypeBamboo;
            bool willow = type == TypeWillow;
            bool reed = type == TypeReed;
            float height = bamboo ? 9.2f : (reed ? 1.15f : 7.4f);

            void Quad(int n, int stride)
            {
                ids.Add(n); ids.Add(n - 1); ids.Add(n - stride);
                ids.Add(n - 1); ids.Add(n - stride - 1); ids.Add(n - stride);
            }

            void Stem(Vector3 p, Vector3 q, float r, float tip)
            {
                var rot = Quaternion.FromToRotation(Vector3.up, q - p);
                for (int j = 0; j < 2; j++)
                {
                    for (int i = 0; i <= 5; i++)
                    {
                        var axis = rot * Rad(PI * 2f * i / 5f);
                        v.Add((j == 0 ? p : q) + axis * (j == 0 ? r : tip));
                        uv.Add(Vector2.left);
                        normals.Add(axis);
                        colors.Add(new Color(0.72f, 0f, 0f, 0f));
                        if (j * i != 0) Quad(v.Count - 1, 6);
                    }
                }
            }

            if (!reed)
            {
                int trunks = bamboo ? 3 : 1;
                for (int j = 0; j < trunks; j++)
                {
                    var dir = Rad(j * 2.1f);
                    var p = Vector3.down * 0.55f;
                    for (int k = 1; k <= 4; k++)
                    {
                        var q = Vector3.up * (height * k * 0.226f) + dir * (k * 0.19f) + Vector3.right * (0.16f * Sin(k * 2f));
                        Stem(p, q, bamboo ? 0.056f : 0.30f - k * 0.042f, bamboo ? 0.042f : 0.24f - k * 0.040f);
                        p = q;
                    }
                }
            }

            int cards = bamboo ? 14 : (willow ? 26 : (reed ? 3 : 30));
            for (int i = 0; i < cards; i++)
            {
                float a = reed ? PI * i / 3f : i * 2.4f;
                var dir = Rad(a);
                var across = Rad(a + PI * 0.5f);
                float y = reed ? 0f : height * (bamboo ? Rand(0.40f, 0.88f) : Rand(0.56f, 0.96f));
                var basePoint = Vector3.up * y + dir * (reed ? 0f : (bamboo ? 0.55f : Rand(0.7f, 2.5f)));
                if (!reed && !bamboo)
                    Stem(Vector3.up * (y - 0.92f) + Vector3.right * 0.42f, basePoint, 0.08f, 0.022f);

                float width = reed ? 1.15f : (bamboo ? 3.2f : 3.5f);
                int segments = reed ? 1 : 2;
                for (int j = 0; j <= 2; j++)
                {
                    for (int k = 0; k <= segments; k++)
                    {
                        float u = (float)k / segments;
                        float t = j * 0.5f;
                        var p = basePoint + across * ((u - 0.5f) * width);
                        if (reed)
                            p += Vector3.up * (t * 1.35f) + dir * (t * t * 0.14f);
                        else if (willow)
                            p += Vector3.down * (t * 4.2f) + dir * (0.34f * t);
                        else
                            p += dir * (t * 1.72f) + Vector3.up * ((i % 3 == 0 ? 2.1f : -1.1f) * t + Sin(t * PI) * 0.62f);

                        v.Add(p);
                        normals.Add(((p - Vector3.up * height * 0.62f).normalized * 0.8f + Vector3.up * 0.2f).normalized);
                        uv.Add(new Vector2(reed ? u * 0.5f : u, willow ? 1f - t : t));
                        float light = Clamp01(p.y / height);
                        colors.Add(new Color(0.42f + light * 0.58f, t, 0f, 0.25f + light * 0.75f));
                        if (j * k != 0) Quad(v.Count - 1, segments + 1);
                    }
                }
            }

            var mesh = new Mesh { name = $"M1K_Foliage_{type}" };
            mesh.SetVertices(v);
            mesh.SetNormals(normals);
            mesh.SetColors(colors);
            mesh.SetUVs(0, uv);
            mesh.SetTriangles(ids, 0);
            mesh.UploadMeshData(true);
            return mesh;
        }

        void OnDestroy()
        {
            ClearAll();
            for (int i = 0; i < meshes.Length; i++)
            {
                if (meshes[i]) Destroy(meshes[i]);
                meshes[i] = null;
            }
        }
    }
}
