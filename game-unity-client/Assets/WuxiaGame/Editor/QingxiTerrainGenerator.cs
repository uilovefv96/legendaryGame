using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using EngineCore.World;
using WuxiaGame.City;
using static UnityEngine.Mathf;

namespace WuxiaGame.Editor
{
    static class QingxiTerrainGenerator
    {
        const string Root="Assets/WuxiaGame/Art/Local/";
        const string Q=Root+"Qingxi/";
        static T Asset<T>(string file,System.Func<T> factory) where T:Object
        {
            var value=AssetDatabase.LoadAssetAtPath<T>(Q+file);
            if(!value) { value=factory(); AssetDatabase.CreateAsset(value,Q+file); }
            EditorUtility.SetDirty(value);
            return value;
        }
        [MenuItem("Legendary/Build Qingxi Terrain")]
        public static void Bake()
        {
            var plan=JsonUtility.FromJson<QingxiRecipe>(File.ReadAllText(Q+"qingxi.json"));
            if(plan.lamps.Length!=32 || plan.people.Length!=16 || plan.jumps.Length!=16 || plan.decals.Length!=18) throw new InvalidDataException("清溪配方不全");
            var river=new Channel{nodes=plan.nodes};
            var data=Asset("QingxiTerrainData.asset",()=>new TerrainData());
            data.heightmapResolution=513;
            data.size=new Vector3(240,44,240);
            var h=new float[513,513];
            for(int j=0;j<=512;j++) for(int i=0;i<=512;i++)
                h[j,i]=Clamp01((plan.SampleHeight(river,i*.46875f-120,j*.46875f-120)+4)/44);
            data.SetHeights(0,0,h);
            var layers=new TerrainLayer[4];
            for(int i=0;i<4;i++)
            {
                int slot=new[]{7,0,6,8}[i];
                var layer=layers[i]=Asset("Layer"+i+".terrainlayer",()=>new TerrainLayer());
                layer.diffuseTexture=AssetDatabase.LoadAssetAtPath<Texture2D>(Root+"City/diffuse"+slot+".png");
                layer.normalMapTexture=AssetDatabase.LoadAssetAtPath<Texture2D>(Root+"City/normal"+slot+".png");
                layer.tileSize=Vector2.one/new[]{.28f,.52f,.24f,.18f}[i];
            }
            data.terrainLayers=layers;
            data.alphamapResolution=512;
            var w=new float[512,512,4];
            for(int j=0;j<512;j++) for(int i=0;i<512;i++)
            {
                float u=i/511f,v=j/511f;
                float rock=QingxiRecipe.Smooth(26,42,data.GetSteepness(u,v));
                float mud=QingxiRecipe.Smooth(2.2f,.2f,data.GetInterpolatedHeight(u,v)-4)*(1-rock);
                float road=QingxiRecipe.RoadMask(u*240-120,v*240-120)*(1-rock-mud);
                w[j,i,0]=mud; w[j,i,1]=road; w[j,i,2]=Max(0,1-mud-rock-road); w[j,i,3]=rock;
            }
            data.SetAlphamaps(0,0,w);
            foreach(var file in Directory.GetFiles(Q,"*.png"))
            {
                var importer=(TextureImporter)AssetImporter.GetAtPath(file);
                importer.alphaIsTransparency=true;
                importer.wrapMode=TextureWrapMode.Clamp;
                importer.SetPlatformTextureSettings(new TextureImporterPlatformSettings{name="WebGL",overridden=true,maxTextureSize=512,format=TextureImporterFormat.DXT5Crunched,compressionQuality=72,crunchedCompression=true});
                if(AssetDatabase.WriteImportSettingsIfDirty(file)) AssetDatabase.ImportAsset(file);
            }
            foreach(var id in new[]{"QingxiTerrain","FoliageCard","Waterfall"})
            {
                var shader=AssetDatabase.LoadAssetAtPath<Shader>("Assets/WuxiaGame/Rendering/"+id+".shader");
                var mat=Asset(id+".mat",()=>new Material(shader));
                mat.shader=shader; mat.enableInstancing=id!="Waterfall";
            }
            if(EditorUserBuildSettings.activeBuildTarget!=BuildTarget.WebGL) PrepareDecals();
            AssetDatabase.SaveAssets();
        }
        static void PrepareDecals()
        {
            var renderer=AssetDatabase.LoadAssetAtPath<UniversalRendererData>("Assets/WuxiaGame/Data/FlagshipRenderer.asset");
            if(!renderer.rendererFeatures.Any(f=>f is DecalRendererFeature))
            {
                var feature=ScriptableObject.CreateInstance<DecalRendererFeature>();
                feature.name="清溪地表贴花";
                var so=new SerializedObject(feature);
                so.FindProperty("m_Settings.technique").enumValueIndex=2;
                so.ApplyModifiedPropertiesWithoutUndo();
                AssetDatabase.AddObjectToAsset(feature,renderer);
                renderer.rendererFeatures.Add(feature);
                EditorUtility.SetDirty(renderer);
            }
            var template=AssetDatabase.LoadAssetAtPath<Material>("Packages/com.unity.render-pipelines.universal/Runtime/Materials/Decal.mat");
            var mat=Asset("QingxiDecal.mat",()=>new Material(template));
            mat.SetTexture("Base_Map",AssetDatabase.LoadAssetAtPath<Texture2D>(Q+"qingxi_decals.png"));
        }
    }
}
