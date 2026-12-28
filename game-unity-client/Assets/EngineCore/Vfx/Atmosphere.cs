using UnityEngine;

namespace EngineCore
{
    public static class Atmosphere
    {
        public static ParticleSystem Precipitation(Transform root, Material material, float rate, bool rain)
        {
            var snow = new GameObject(rain ? "Rain" : "Flakes").AddComponent<ParticleSystem>();
            snow.transform.SetParent(root, false);
            snow.transform.localPosition = Vector3.up * 6;
            snow.transform.localRotation = Quaternion.Euler(90, 0, 0);
            snow.Stop();
            var main = snow.main;
            main.startSize = rain ? .009f : .024f;
            main.startSpeed = rain ? 9 : 1;
            main.startLifetime = rain ? .67f : 6;
            var shape = snow.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(24, 26, 1);
            var emission = snow.emission;
            emission.rateOverTime = rate;
            var renderer = snow.GetComponent<ParticleSystemRenderer>();
            renderer.sharedMaterial = material;
            if (rain)
            {
                renderer.renderMode = ParticleSystemRenderMode.Stretch;
                renderer.lengthScale = 18;
                renderer.velocityScale = .008f;
            }
            snow.Simulate(5);
            snow.Play();
            return snow;
        }

        public static Transform Arc(Transform root, Material material)
        {
            var pivot = new GameObject("Arc").transform;
            pivot.SetParent(root, false);
            for (int k = 0; k < 2; k++)
            {
                var line = new GameObject("Trail").AddComponent<LineRenderer>();
                line.transform.SetParent(pivot, false);
                line.useWorldSpace = false;
                line.positionCount = 49;
                line.widthMultiplier = k == 0 ? .045f : .012f;
                line.widthCurve = new AnimationCurve(new Keyframe(0, 0), new Keyframe(.55f, 1), new Keyframe(1, 0));
                line.sharedMaterial = material;
                for (int n = 0; n <= 48; n++)
                {
                    float a = (n - 24) * .052f, r = 1 + .09f * k;
                    line.SetPosition(n, new Vector3(-r * Mathf.Sin(a), .48f + .007f * n, r * Mathf.Cos(a)));
                }
            }
            return pivot;
        }
    }
}
