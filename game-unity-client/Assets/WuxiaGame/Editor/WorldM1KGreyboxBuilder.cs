using System.IO;
using EngineCore;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using WuxiaGame.WorldM1K;

namespace WuxiaGame.Editor
{
    /// <summary>
    /// 原子生成 M 级 1 km Gate 3 灰盒材质与独立场景（不放进 Resources/，避免污染 WebGL 首包）。
    /// </summary>
    public static class WorldM1KGreyboxBuilder
    {
        public const string ScenePath = "Assets/WuxiaGame/Scenes/WorldM1KGreybox.unity";
        public const string MaterialPath = "Assets/WuxiaGame/WorldM1K/WorldM1KGreybox.mat";
        public const string ShaderPath = "Assets/WuxiaGame/WorldM1K/Shaders/WuxiaGreybox.shader";

        [MenuItem("Legendary/Ensure World M1K Greybox Scene")]
        public static void EnsureScene()
        {
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(ShaderPath);
            if (!shader) throw new FileNotFoundException("缺失灰盒着色器：" + ShaderPath);

            var mat = AssetDatabase.LoadAssetAtPath<Material>(MaterialPath);
            if (!mat)
            {
                mat = new Material(shader) { name = "WorldM1KGreybox" };
                AssetDatabase.CreateAsset(mat, MaterialPath);
            }
            else if (mat.shader != shader)
            {
                mat.shader = shader;
                EditorUtility.SetDirty(mat);
            }

            if (!File.Exists(ScenePath))
            {
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

                var root = new GameObject("WorldM1K");
                var vol = root.AddComponent<Volume>();
                vol.isGlobal = true;
                var profile = AssetDatabase.LoadAssetAtPath<VolumeProfile>("Assets/DefaultVolumeProfile.asset");
                if (profile) vol.sharedProfile = profile;

                var camGo = new GameObject("Main Camera") { tag = "MainCamera" };
                camGo.transform.SetParent(root.transform, false);
                var cam = camGo.AddComponent<Camera>();
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 1800f;
                cam.fieldOfView = 50f;
                cam.allowHDR = true;
                cam.allowMSAA = true;
                var urpCam = camGo.AddComponent<UniversalAdditionalCameraData>();
                urpCam.renderPostProcessing = true;
                var follow = camGo.AddComponent<FollowCamera>();

                var sunGo = new GameObject("Sun");
                sunGo.transform.SetParent(root.transform, false);
                sunGo.transform.rotation = Quaternion.Euler(38f, -38f, 0f);
                var light = sunGo.AddComponent<Light>();
                light.type = LightType.Directional;
                light.intensity = 2.15f;
                light.shadows = LightShadows.Soft;
                RenderSettings.sun = light;

                var ctrl = root.AddComponent<WorldM1KController>();
                ctrl.greyboxMaterial = mat;
                ctrl.view = follow;
                ctrl.sun = light;

                EditorSceneManager.SaveScene(scene, ScenePath);
                AssetDatabase.ImportAsset(ScenePath);
                Debug.Log("CREATED " + ScenePath);
            }
            AssetDatabase.SaveAssets();
        }
    }
}
