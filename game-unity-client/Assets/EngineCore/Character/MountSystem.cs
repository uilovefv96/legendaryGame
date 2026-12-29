using System;
using System.Collections.Generic;
using UnityEngine;

namespace EngineCore
{
    /// <summary>
    /// 坐骑表现抽象接口：预留清晰 SaddleSocket 挂载点与驱动接口，
    /// 供后续 6800 交付高精 FBX 骏马资产时无缝替换当前轻量占位骨架。
    /// </summary>
    public interface IMountVisual
    {
        Transform Root { get; }
        Transform SaddleSocket { get; }
        void SetVisible(bool visible);
        void SetStride(float speedRatio, float deltaTime);
        void Dispose();
    }

    /// <summary>
    /// 轻量纯代码新国风骏马占位骨架（零外部大资产、零运行期 GC、统一管理创建资源并在 Dispose 销毁）。
    /// </summary>
    public sealed class ProceduralSteedVisual : IMountVisual
    {
        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int BaseTintId = Shader.PropertyToID("_BaseTint");

        public Transform Root { get; }
        public Transform SaddleSocket { get; }

        readonly Transform bodyPivot;
        readonly Transform neckPivot;
        readonly Transform tailPivot;
        readonly Transform[] legPivots = new Transform[4];
        readonly List<Mesh> ownedMeshes = new(16);
        readonly Material sharedMaterial;
        readonly bool ownsMaterial;
        readonly bool usesVertexColor;
        readonly MaterialPropertyBlock mpb;

        float stridePhase;

        public ProceduralSteedVisual(Transform owner, Material baseMaterial = null)
        {
            var go = new GameObject("Steed_Placeholder");
            Root = go.transform;
            Root.SetParent(owner, false);
            Root.localPosition = Vector3.zero;
            Root.localRotation = Quaternion.identity;

            if (baseMaterial)
            {
                sharedMaterial = baseMaterial;
                ownsMaterial = false;
                usesVertexColor = baseMaterial.HasProperty(BaseTintId) || baseMaterial.HasProperty("_GridStrength");
            }
            else
            {
                var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Sprites/Default");
                sharedMaterial = new Material(shader) { name = "Steed_Runtime_Mat" };
                ownsMaterial = true;
                usesVertexColor = false;
            }
            if (!usesVertexColor) mpb = new MaterialPropertyBlock();

            // 枣红墨鬣江湖骏马 + 暗金鞍具 + 朱砂鞍垫（7-2-1 克制古风配色）
            Color coatBay = new(0.28f, 0.14f, 0.09f);
            Color coatDark = new(0.18f, 0.09f, 0.06f);
            Color maneInk = new(0.08f, 0.07f, 0.08f);
            Color hoofSlate = new(0.12f, 0.12f, 0.13f);
            Color leather = new(0.22f, 0.13f, 0.08f);
            Color blanket = new(0.56f, 0.16f, 0.12f);
            Color bronzeGold = new(0.84f, 0.66f, 0.28f);

            bodyPivot = new GameObject("BodyPivot").transform;
            bodyPivot.SetParent(Root, false);
            bodyPivot.localPosition = new Vector3(0f, 1.04f, 0f);

            // 躯干、胸肩与臀部（塑造修长战马剪影）
            AddPart("Barrel", PrimitiveType.Capsule, bodyPivot, new Vector3(0f, 0.02f, -0.02f), Quaternion.Euler(90f, 0f, 0f), new Vector3(0.58f, 0.86f, 0.56f), coatBay);
            AddPart("Chest", PrimitiveType.Sphere, bodyPivot, new Vector3(0f, 0.08f, 0.58f), Quaternion.identity, new Vector3(0.54f, 0.58f, 0.56f), coatBay * 1.04f);
            AddPart("Haunch", PrimitiveType.Sphere, bodyPivot, new Vector3(0f, 0.06f, -0.62f), Quaternion.identity, new Vector3(0.55f, 0.56f, 0.58f), coatDark);

            // 鞍垫、皮鞍、前后鞍桥与金镫
            AddPart("SaddleBlanket", PrimitiveType.Cube, bodyPivot, new Vector3(0f, 0.24f, -0.06f), Quaternion.identity, new Vector3(0.64f, 0.16f, 0.72f), blanket);
            AddPart("SaddleSeat", PrimitiveType.Cube, bodyPivot, new Vector3(0f, 0.34f, -0.08f), Quaternion.identity, new Vector3(0.42f, 0.11f, 0.50f), leather);
            AddPart("Pommel", PrimitiveType.Cube, bodyPivot, new Vector3(0f, 0.42f, 0.16f), Quaternion.Euler(-18f, 0f, 0f), new Vector3(0.30f, 0.14f, 0.07f), bronzeGold);
            AddPart("Cantle", PrimitiveType.Cube, bodyPivot, new Vector3(0f, 0.42f, -0.32f), Quaternion.Euler(16f, 0f, 0f), new Vector3(0.34f, 0.15f, 0.07f), bronzeGold);
            AddPart("Stirrup_L", PrimitiveType.Cube, bodyPivot, new Vector3(-0.33f, -0.08f, 0.02f), Quaternion.identity, new Vector3(0.05f, 0.36f, 0.06f), bronzeGold);
            AddPart("Stirrup_R", PrimitiveType.Cube, bodyPivot, new Vector3(0.33f, -0.08f, 0.02f), Quaternion.identity, new Vector3(0.05f, 0.36f, 0.06f), bronzeGold);

            // 标准鞍座挂点（供骑手视觉子节点贴合及 6800 高精马模无缝对接）
            SaddleSocket = new GameObject("SaddleSocket").transform;
            SaddleSocket.SetParent(Root, false);
            SaddleSocket.localPosition = new Vector3(0f, 1.02f, -0.06f);
            SaddleSocket.localRotation = Quaternion.identity;

            // 昂首马颈、马首、口鼻、双耳、墨鬣与金络头
            neckPivot = new GameObject("NeckPivot").transform;
            neckPivot.SetParent(bodyPivot, false);
            neckPivot.localPosition = new Vector3(0f, 0.22f, 0.68f);
            neckPivot.localRotation = Quaternion.Euler(32f, 0f, 0f);

            AddPart("Neck", PrimitiveType.Capsule, neckPivot, new Vector3(0f, 0.42f, 0.06f), Quaternion.Euler(8f, 0f, 0f), new Vector3(0.28f, 0.48f, 0.34f), coatBay);
            AddPart("Mane", PrimitiveType.Cube, neckPivot, new Vector3(0f, 0.48f, -0.13f), Quaternion.Euler(6f, 0f, 0f), new Vector3(0.07f, 0.64f, 0.14f), maneInk);
            AddPart("Head", PrimitiveType.Capsule, neckPivot, new Vector3(0f, 0.84f, 0.24f), Quaternion.Euler(78f, 0f, 0f), new Vector3(0.22f, 0.30f, 0.24f), coatDark);
            AddPart("Muzzle", PrimitiveType.Cube, neckPivot, new Vector3(0f, 0.78f, 0.46f), Quaternion.Euler(28f, 0f, 0f), new Vector3(0.15f, 0.14f, 0.19f), maneInk);
            AddPart("Bridle", PrimitiveType.Cube, neckPivot, new Vector3(0f, 0.82f, 0.36f), Quaternion.Euler(28f, 0f, 0f), new Vector3(0.19f, 0.04f, 0.24f), bronzeGold);
            AddPart("Ear_L", PrimitiveType.Cube, neckPivot, new Vector3(-0.08f, 1.02f, 0.12f), Quaternion.Euler(-12f, 0f, 14f), new Vector3(0.05f, 0.15f, 0.06f), coatDark);
            AddPart("Ear_R", PrimitiveType.Cube, neckPivot, new Vector3(0.08f, 1.02f, 0.12f), Quaternion.Euler(-12f, 0f, -14f), new Vector3(0.05f, 0.15f, 0.06f), coatDark);

            // 飘逸马尾
            tailPivot = new GameObject("TailPivot").transform;
            tailPivot.SetParent(bodyPivot, false);
            tailPivot.localPosition = new Vector3(0f, 0.20f, -0.84f);
            tailPivot.localRotation = Quaternion.Euler(18f, 0f, 0f);
            AddPart("TailUpper", PrimitiveType.Capsule, tailPivot, new Vector3(0f, -0.32f, -0.09f), Quaternion.Euler(16f, 0f, 0f), new Vector3(0.14f, 0.36f, 0.15f), maneInk);
            AddPart("TailLower", PrimitiveType.Cube, tailPivot, new Vector3(0f, -0.62f, -0.18f), Quaternion.Euler(22f, 0f, 0f), new Vector3(0.11f, 0.42f, 0.12f), maneInk);

            // 四肢关节（FL, FR, BL, BR），脚底严守 Y=0
            Vector3[] legAnchors =
            {
                new(-0.20f, -0.10f, 0.54f),
                new(0.20f, -0.10f, 0.54f),
                new(-0.21f, -0.08f, -0.56f),
                new(0.21f, -0.08f, -0.56f)
            };
            string[] legNames = { "Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR" };
            for (int i = 0; i < 4; i++)
            {
                var pivot = new GameObject(legNames[i]).transform;
                pivot.SetParent(bodyPivot, false);
                pivot.localPosition = legAnchors[i];
                legPivots[i] = pivot;
                AddPart("Upper", PrimitiveType.Capsule, pivot, new Vector3(0f, -0.24f, 0f), Quaternion.identity, new Vector3(0.14f, 0.26f, 0.15f), coatBay);
                AddPart("Lower", PrimitiveType.Capsule, pivot, new Vector3(0f, -0.64f, 0f), Quaternion.identity, new Vector3(0.10f, 0.24f, 0.10f), coatDark);
                AddPart("Hoof", PrimitiveType.Cylinder, pivot, new Vector3(0f, -0.90f, 0.02f), Quaternion.identity, new Vector3(0.12f, 0.06f, 0.13f), hoofSlate);
            }

            Root.gameObject.SetActive(false);
        }

        void AddPart(string name, PrimitiveType type, Transform parent, Vector3 pos, Quaternion rot, Vector3 scale, Color color)
        {
            var go = GameObject.CreatePrimitive(type);
            go.name = name;
            var col = go.GetComponent<Collider>();
            if (col) UnityEngine.Object.Destroy(col);

            var t = go.transform;
            t.SetParent(parent, false);
            t.localPosition = pos;
            t.localRotation = rot;
            t.localScale = scale;

            var mr = go.GetComponent<MeshRenderer>();
            mr.sharedMaterial = sharedMaterial;

            if (usesVertexColor)
            {
                var mf = go.GetComponent<MeshFilter>();
                var mesh = UnityEngine.Object.Instantiate(mf.sharedMesh);
                var cols = new Color[mesh.vertexCount];
                for (int i = 0; i < cols.Length; i++) cols[i] = color;
                mesh.colors = cols;
                mf.sharedMesh = mesh;
                ownedMeshes.Add(mesh);
            }
            else
            {
                mpb.Clear();
                mpb.SetColor(BaseColorId, color);
                mr.SetPropertyBlock(mpb);
            }
        }

        public void SetVisible(bool visible)
        {
            if (Root && Root.gameObject.activeSelf != visible)
                Root.gameObject.SetActive(visible);
        }

        public void SetStride(float speedRatio, float deltaTime)
        {
            if (!Root || !Root.gameObject.activeSelf) return;

            float clamped = Mathf.Clamp01(speedRatio);
            float rate = Mathf.Lerp(2.0f, 13.5f, clamped);
            stridePhase += deltaTime * rate;

            float swing = Mathf.Lerp(3f, 38f, clamped);
            // 四拍奔袭相位差（FL, FR, BL, BR）
            legPivots[0].localRotation = Quaternion.Euler(Mathf.Sin(stridePhase) * swing, 0f, 0f);
            legPivots[1].localRotation = Quaternion.Euler(Mathf.Sin(stridePhase + 0.72f) * swing, 0f, 0f);
            legPivots[2].localRotation = Quaternion.Euler(Mathf.Sin(stridePhase + 3.14f) * swing, 0f, 0f);
            legPivots[3].localRotation = Quaternion.Euler(Mathf.Sin(stridePhase + 3.86f) * swing, 0f, 0f);

            float heave = Mathf.Sin(stridePhase * 2f) * Mathf.Lerp(0.012f, 0.068f, clamped);
            float pitch = Mathf.Cos(stridePhase) * Mathf.Lerp(0.6f, 4.5f, clamped);
            bodyPivot.localPosition = new Vector3(0f, 1.04f + heave, 0f);
            bodyPivot.localRotation = Quaternion.Euler(pitch, 0f, 0f);

            neckPivot.localRotation = Quaternion.Euler(Mathf.Lerp(28f, 42f, clamped) + Mathf.Sin(stridePhase * 2f - 0.5f) * (2.5f + clamped * 4.5f), 0f, 0f);
            tailPivot.localRotation = Quaternion.Euler(Mathf.Lerp(16f, 52f, clamped) + Mathf.Sin(stridePhase * 1.5f) * (3f + clamped * 8f), 0f, 0f);
        }

        public void Dispose()
        {
            for (int i = 0; i < ownedMeshes.Count; i++)
            {
                if (ownedMeshes[i]) UnityEngine.Object.Destroy(ownedMeshes[i]);
            }
            ownedMeshes.Clear();
            if (ownsMaterial && sharedMaterial) UnityEngine.Object.Destroy(sharedMaterial);
            if (Root) UnityEngine.Object.Destroy(Root.gameObject);
        }
    }

    /// <summary>
    /// 通用骑乘控制器（T 键呼马、14.0 m/s 标定速度、进战/受击/轻功安全下马、零 GC）。
    /// </summary>
    public sealed class MountController
    {
        public const float MountSpeed = 14.0f;

        /// <summary>
        /// 后续 6800 高精马模替换工厂（为空时默认实例化轻量 ProceduralSteedVisual）。
        /// </summary>
        public static Func<Transform, Material, IMountVisual> CustomVisualFactory;

        public bool IsMounted { get; private set; }
        public IMountVisual Visual { get; private set; }
        public float SaddleHeight => IsMounted && Visual != null && Visual.SaddleSocket
            ? Visual.SaddleSocket.localPosition.y
            : 0f;
        public string LastDismountReason { get; private set; } = "";

        public event Action<bool, string> MountStateChanged;

        public void Initialize(Transform owner, Material sharedMat = null)
        {
            Dispose();
            Visual = CustomVisualFactory != null
                ? CustomVisualFactory(owner, sharedMat)
                : new ProceduralSteedVisual(owner, sharedMat);
            Visual.SetVisible(false);
            IsMounted = false;
        }

        public void ReplaceVisual(IMountVisual nextVisual)
        {
            Visual?.Dispose();
            Visual = nextVisual;
            Visual?.SetVisible(IsMounted);
        }

        public bool ToggleMount(bool canMount)
        {
            if (IsMounted)
            {
                Dismount("manual");
                return false;
            }
            return TryMount(canMount);
        }

        public bool TryMount(bool canMount)
        {
            if (!canMount || Visual == null) return false;
            if (IsMounted) return true;
            IsMounted = true;
            LastDismountReason = "";
            Visual.SetVisible(true);
            MountStateChanged?.Invoke(true, "mount");
            return true;
        }

        public void Dismount(string reason)
        {
            if (!IsMounted) return;
            IsMounted = false;
            LastDismountReason = reason;
            Visual?.SetVisible(false);
            MountStateChanged?.Invoke(false, reason);
        }

        public void NotifyCombatOrHit() => Dismount("combat_or_hit");
        public void NotifyQinggongJump() => Dismount("qinggong_jump");

        public void Tick(float currentSpeed, float deltaTime)
        {
            if (!IsMounted || Visual == null) return;
            Visual.SetStride(currentSpeed / MountSpeed, deltaTime);
        }

        public void Dispose()
        {
            IsMounted = false;
            Visual?.Dispose();
            Visual = null;
        }
    }
}
