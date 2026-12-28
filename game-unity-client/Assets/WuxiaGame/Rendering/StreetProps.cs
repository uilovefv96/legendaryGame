using UnityEngine;
using EngineCore.Rendering;

namespace WuxiaGame
{
    // 灯柱和檐口都参与深度、主光投影及 SSAO；灯芯与暖色点光独立。
    public sealed class StreetProps
    {
        readonly Transform parent;
        readonly Material wood, brass, slate, paper, steel;
        readonly Light[] lamps = new Light[2];

        public StreetProps(Transform parent, Material lit, Material glow)
        {
            this.parent = parent;
            wood = new Material(lit) { color = new Color(.27f,.105f,.07f) };
            brass = new Material(lit) { color = new Color(.82f,.56f,.25f) };
            slate = new Material(lit) { color = new Color(.37f,.41f,.44f) };
            steel = new Material(lit) { color = new Color(.63f,.85f,.89f) };
            steel.SetFloat("_Smoothness", .87f);
            paper = new Material(glow);
            for (int i = 0; i < 2; i++) Lantern(i, i == 0 ? -1 : 1);
        }

        static Transform Part(Transform root, PrimitiveType type, Material material, Vector3 pos, Vector3 size)
        {
            var obj = GameObject.CreatePrimitive(type);
            Object.Destroy(obj.GetComponent<Collider>());
            obj.transform.SetParent(root, false);
            obj.transform.localPosition = pos;
            obj.transform.localScale = size;
            obj.GetComponent<Renderer>().sharedMaterial = material;
            return obj.transform;
        }

        void Lantern(int i, int side)
        {
            var stand = new GameObject("Lantern").transform;
            stand.SetParent(parent, false);
            stand.localPosition = new Vector3(side * 2.48f, 0, i == 0 ? .58f : .96f);
            void Box(Material mat, float y, float w, float h, float d) =>
                Part(stand, PrimitiveType.Cube, mat, Vector3.up*y, new Vector3(w,h,d));
            Box(slate,.09f,.54f,.18f,.54f);
            Box(slate,.24f,.4f,.14f,.4f);
            Box(wood,1.36f,.18f,2.1f,.18f);
            Box(brass,.36f,.21f,.08f,.21f);
            Box(brass,2.18f,.21f,.08f,.21f);
            Box(wood,2.39f,1.3f,.12f,.2f);
            for (int s = -1; s <= 1; s += 2)
            {
                var roof = Part(stand,PrimitiveType.Cube,slate,new Vector3(s*.36f,2.6f,0),new Vector3(.84f,.09f,.86f));
                roof.localRotation = Quaternion.Euler(0,0,-s*19);
            }
            var shade = new GameObject("Silk Lamp").transform;
            shade.SetParent(stand,false);
            shade.localPosition = new Vector3(-side*.48f,1.86f,0);
            Part(shade,PrimitiveType.Sphere,paper,Vector3.zero,new Vector3(.44f,.56f,.44f));
            for (int k = -2; k <= 2; k++)
            {
                float w = .45f*Mathf.Sqrt(1-k*k*.17f);
                Part(shade,PrimitiveType.Cylinder,wood,Vector3.up*(k*.115f),new Vector3(w,.006f,w));
            }
            Part(shade,PrimitiveType.Cylinder,brass,Vector3.up*.37f,new Vector3(.04f,.12f,.04f));
            Part(shade,PrimitiveType.Cylinder,brass,Vector3.down*.39f,new Vector3(.055f,.13f,.055f));
            var light = shade.gameObject.AddComponent<Light>();
            light.type = LightType.Point;
            light.color = new Color(1,.47f,.16f);
            light.range = 4.2f;
            lamps[i] = light;
        }

        public void Illuminate(LightingRecipe style, Weather weather)
        {
            float power = style.lamp * (weather == Weather.Rain ? 1.35f : 1);
            paper.color = new Color(1,.28f,.032f) * (1.15f + power*.68f);
            slate.SetFloat("_Smoothness", weather == Weather.Rain ? .91f : .28f + style.wet);
            for (int i = 0; i < lamps.Length; i++)
            {
                lamps[i].intensity = power;
                Vector3 p = lamps[i].transform.position;
                Shader.SetGlobalVector(i == 0 ? "_LanternLeft" : "_LanternRight", new Vector4(p.x,p.y,p.z,power*.28f));
            }
        }

        public Transform Sword(Transform root)
        {
            var hilt = new GameObject("Jian").transform;
            hilt.SetParent(root,false);
            Part(hilt,PrimitiveType.Cylinder,wood,Vector3.zero,new Vector3(.035f,.12f,.035f));
            Part(hilt,PrimitiveType.Cube,brass,Vector3.up*.12f,new Vector3(.16f,.028f,.036f));
            Part(hilt,PrimitiveType.Sphere,brass,Vector3.down*.12f,Vector3.one*.05f);
            Part(hilt,PrimitiveType.Cube,steel,Vector3.up*.52f,new Vector3(.038f,.79f,.012f));
            return hilt;
        }
    }
}
