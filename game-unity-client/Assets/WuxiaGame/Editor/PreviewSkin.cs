using System;
using UnityEditor;
using UnityEngine;

namespace WuxiaGame.Editor
{
    // 仅修正本地试装双侠。源件前臂末端渐变回躯干，放下手臂时会拉长手指。
    sealed class PreviewSkin : AssetPostprocessor
    {
        public override uint GetVersion() => 1;

        void OnPostprocessModel(GameObject model)
        {
            const string folder = "Assets/WuxiaGame/Art/Resources/Local/";
            if (assetPath != folder + "male.fbx" && assetPath != folder + "female.fbx") return;
            foreach (var skin in model.GetComponentsInChildren<SkinnedMeshRenderer>())
            {
                var mesh = skin.sharedMesh;
                var points = mesh.vertices;
                var weights = mesh.boneWeights;
                var bones = skin.bones;
                var toRoot = model.transform.worldToLocalMatrix * skin.transform.localToWorldMatrix;
                foreach (string side in new[] { "r", "l" })
                {
                    int arm = Array.FindIndex(bones, b => b.name == "upperarm_" + side);
                    if (arm < 0) throw new InvalidOperationException("缺失上臂骨");
                    Vector3 pivot = model.transform.InverseTransformPoint(bones[arm].position);
                    int changed = 0;
                    for (int i = 0; i < points.Length; i++)
                    {
                        var p = toRoot.MultiplyPoint3x4(points[i]);
                        // 肩外约两倍肩半宽处以下的手掌、袖口刚性跟随同侧上臂。
                        if (p.x / pivot.x < 1.87f || p.y / pivot.y < .48f || p.y > pivot.y) continue;
                        weights[i] = new BoneWeight { boneIndex0 = arm, weight0 = 1 };
                        changed++;
                    }
                    Debug.Log($"PREVIEW {model.name} {side} {pivot:F3} count={changed}");
                }
                mesh.boneWeights = weights;
            }
        }
    }
}
